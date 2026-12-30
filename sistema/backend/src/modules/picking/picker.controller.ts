import { searchProductIdsByWords } from '../../common/unaccent-search'
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { RequireModule } from '../../common/decorators/require-module.decorator'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { ModuleAccessGuard } from '../../common/guards/module-access.guard'
import { TenantAccessGuard } from '../../common/guards/tenant-access.guard'
import { getTenantContext, TenantContextRequest } from '../../common/tenant/tenant-context'
import {
  AddItemToOrderDto,
  FinishPickingTaskDto,
  IdentifyPickerDto,
  MissingPickingItemDto,
  PickPickingItemDto,
  ResetPickedItemDto,
  SubstitutePickingItemDto,
  SuggestSubstitutionDto,
  DecideSuggestionDto,
} from './dto/picking.dto'
import { PickingService } from './picking.service'
import { PickerPeopleService } from './picker-people.service'
import { OrdersService } from '../orders/orders.service'
import { RelaxedThrottle } from '../../common/decorators/relaxed-throttle.decorator'

@ApiTags('Picker')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, TenantAccessGuard, ModuleAccessGuard)
@RequireModule('picking')
@RelaxedThrottle()
@Controller('picker')
export class PickerController {
  constructor(
    private readonly pickingService: PickingService,
    private readonly ordersService: OrdersService,
    private readonly people: PickerPeopleService,
  ) {}

  @Get('orders')
  @ApiOperation({ summary: 'Buscar pedidos com filtros' })
  async searchOrders(
    @Req() req: TenantContextRequest,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.pickingService.searchOrders(getTenantContext(req), { q, status, dateFrom, dateTo })
  }

  @Get('orders/:orderId')
  @ApiOperation({ summary: 'Ver o pedido sem iniciar a separacao' })
  async viewOrder(@Param('orderId') orderId: string, @Req() req: TenantContextRequest) {
    const ctx = getTenantContext(req)
    const [view, people] = await Promise.all([this.pickingService.viewOrder(orderId, ctx), this.people.listActive(ctx)])
    return { ...view, people }
  }

  @Post('orders/:orderId/start')
  @ApiOperation({ summary: 'Iniciar separacao de um pedido' })
  async startOrderPicking(
    @Param('orderId') orderId: string,
    @Body() dto: IdentifyPickerDto,
    @Req() req: TenantContextRequest,
  ) {
    const ctx = getTenantContext(req)
    const actor = this.actorFromRequest(req)
    const person = dto?.personId ? await this.people.findActive(dto.personId, ctx) : null
    const task = await this.pickingService.ensureTaskForOrder(orderId, ctx, { assignedToId: req.user?.id }, actor)
    // Reabrir o pedido enquanto espera o cliente nao recomeca a separacao (08/10/2026).
    if (task.status === 'PENDING') {
      return this.pickingService.startTask(task.id, ctx, actor, person)
    }
    return person ? this.pickingService.identifyPicker(task.id, person, ctx, actor) : task
  }

  @Post('tasks/:id/identify')
  @ApiOperation({ summary: 'Dizer ou trocar quem esta separando' })
  async identify(@Param('id') id: string, @Body() dto: IdentifyPickerDto, @Req() req: TenantContextRequest) {
    const ctx = getTenantContext(req)
    const person = await this.people.findActive(String(dto.personId || ''), ctx)
    return this.pickingService.identifyPicker(id, person, ctx, this.actorFromRequest(req))
  }

  @Post('orders/:orderId/send-to-cashier')
  @ApiOperation({ summary: 'Enviar pedido separado para o caixa' })
  async sendToCashier(
    @Param('orderId') orderId: string,
    @Body() body: { deliveryInstructions?: string },
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.sendToCashier(orderId, getTenantContext(req), this.actorFromRequest(req), body?.deliveryInstructions)
  }

  @Post('orders/:orderId/finish')
  @ApiOperation({ summary: 'Marcar como entregue ou concluir o pedido (depois do caixa)' })
  async finishOrder(@Param('orderId') orderId: string, @Req() req: TenantContextRequest) {
    return this.ordersService.finishFromPicking(orderId, this.actorFromRequest(req))
  }

  @Get('tasks')
  @ApiOperation({ summary: 'Listar minhas tarefas de separacao' })
  async listMyTasks(
    @Req() req: TenantContextRequest,
    @Query('status') status?: string,
  ) {
    const pickerId = req.user?.id
    return this.pickingService.listTasks(getTenantContext(req), {
      assignedToId: pickerId,
      status,
    })
  }

  @Get('tasks/available')
  @ApiOperation({ summary: 'Listar tarefas disponiveis para assumir' })
  async listAvailableTasks(@Req() req: TenantContextRequest) {
    const all = await this.pickingService.listTasks(getTenantContext(req), { status: 'PENDING' })
    return all.filter((t: any) => !t.assignedToId)
  }

  @Get('tasks/:id')
  @ApiOperation({ summary: 'Detalhar tarefa de separacao' })
  async findTask(@Param('id') id: string, @Req() req: TenantContextRequest) {
    return this.pickingService.findTask(id, getTenantContext(req))
  }

  @Post('tasks/:id/claim')
  @ApiOperation({ summary: 'Assumir tarefa nao atribuida' })
  async claimTask(@Param('id') id: string, @Req() req: TenantContextRequest) {
    const pickerId = req.user?.id
    return this.pickingService.assignTask(id, pickerId, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/start')
  @ApiOperation({ summary: 'Iniciar separacao' })
  async startTask(@Param('id') id: string, @Req() req: TenantContextRequest) {
    return this.pickingService.startTask(id, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/items/:itemId/pick')
  @ApiOperation({ summary: 'Confirmar item separado (scan, digitacao ou marcacao)' })
  async pickItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: PickPickingItemDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.pickItem(id, itemId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/items/:itemId/missing')
  @ApiOperation({ summary: 'Marcar item faltante' })
  async markItemMissing(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: MissingPickingItemDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.markItemMissing(id, itemId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/items/:itemId/substitute')
  @ApiOperation({ summary: 'Registrar substituicao' })
  async substituteItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: SubstitutePickingItemDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.substituteItem(id, itemId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  // ---- Troca sugerida (08/10/2026) ----
  @Post('tasks/:id/items/:itemId/suggestion')
  @ApiOperation({ summary: 'Sugerir troca para item em falta' })
  async suggestSubstitution(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: SuggestSubstitutionDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.suggestSubstitution(id, itemId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('suggestions/:id/cancel')
  @ApiOperation({ summary: 'Apagar troca sugerida ainda sem resposta' })
  async cancelSuggestion(@Param('id') id: string, @Req() req: TenantContextRequest) {
    return this.pickingService.cancelSuggestion(id, getTenantContext(req))
  }

  @Post('orders/:orderId/suggestions/send')
  @ApiOperation({ summary: 'Mensagem do WhatsApp com as trocas sugeridas' })
  async sendSuggestions(@Param('orderId') orderId: string, @Req() req: TenantContextRequest) {
    return this.pickingService.sendSuggestions(orderId, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('suggestions/:id/decide')
  @ApiOperation({ summary: 'Registrar a resposta do cliente a uma troca' })
  async decideSuggestion(@Param('id') id: string, @Body() dto: DecideSuggestionDto, @Req() req: TenantContextRequest) {
    return this.pickingService.decideSuggestion(id, dto.accept, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('orders/:orderId/suggestions/expire')
  @ApiOperation({ summary: 'Seguir sem as trocas depois do prazo de resposta' })
  async expireSuggestions(@Param('orderId') orderId: string, @Req() req: TenantContextRequest) {
    return this.pickingService.expireSuggestions(orderId, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/items/:itemId/reset')
  @ApiOperation({ summary: 'Desfazer separacao de item (reabrir para correcao)' })
  async resetPickedItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: ResetPickedItemDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.resetPickedItem(id, itemId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('tasks/:id/items/:itemId/remove')
  @ApiOperation({ summary: 'Remover item incluido durante separacao' })
  async removeAddedItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.removeAddedItem(id, itemId, getTenantContext(req), this.actorFromRequest(req))
  }

  @Post('orders/:orderId/add-item')
  @ApiOperation({ summary: 'Incluir produto no pedido durante separacao' })
  async addItemToOrder(
    @Param('orderId') orderId: string,
    @Body() dto: AddItemToOrderDto,
    @Req() req: TenantContextRequest,
  ) {
    return this.pickingService.addItemToOrder(orderId, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Get('products/search')
  @ApiOperation({ summary: 'Buscar produtos para inclusao' })
  async searchProducts(
    @Query('q') q: string,
    @Req() req: TenantContextRequest,
  ) {
    const ctx = getTenantContext(req)
    const term = (q || '').trim()
    if (term.length < 2) return []

    const prisma = this.pickingService['prisma']
    const select = { id: true, name: true, ean: true, price: true, promotionalPrice: true, unit: true, isFractional: true }
    const LIMIT = 15
    const scope = { tenantId: ctx.tenantId, storeId: ctx.storeId, active: true }

    // So numero: e codigo de barras (lido pela camera ou digitado).
    if (/^\d{4,}$/.test(term)) {
      const exact = await prisma.product.findMany({
        where: { ...scope, OR: [{ ean: term }, { secondaryEans: { has: term } }] },
        select,
        take: LIMIT,
      })
      if (exact.length) return exact
      return prisma.product.findMany({
        where: { ...scope, ean: { contains: term } },
        select,
        orderBy: { name: 'asc' },
        take: LIMIT,
      })
    }

    // Por palavras, em qualquer ordem (08/10/2026): "arroz tio joao" acha o
    // "Arroz Branco Tipo 1 Longo Fino Tio Joao Pacote 1kg". Antes a frase
    // precisava aparecer inteira, na ordem do cadastro.
    const ids = await searchProductIdsByWords(prisma, term, ctx, LIMIT)
    if (!ids.length) return []
    const found = await prisma.product.findMany({ where: { id: { in: ids } }, select })
    const byId = new Map(found.map((product) => [product.id, product]))
    return ids.map((id) => byId.get(id)).filter(Boolean)
  }

  @Post('tasks/:id/finish')
  @ApiOperation({ summary: 'Finalizar separacao' })
  async finishTask(@Param('id') id: string, @Body() dto: FinishPickingTaskDto, @Req() req: TenantContextRequest) {
    return this.pickingService.finishTask(id, dto, getTenantContext(req), this.actorFromRequest(req))
  }

  @Get('me')
  @ApiOperation({ summary: 'Dados do separador logado' })
  async getMe(@Req() req: TenantContextRequest) {
    return {
      id: req.user?.id,
      name: req.user?.name,
      email: req.user?.email,
      role: req.user?.role,
    }
  }

  private actorFromRequest(req: TenantContextRequest) {
    return {
      actorType: 'PICKER',
      actorId: req.user?.id,
    }
  }
}
