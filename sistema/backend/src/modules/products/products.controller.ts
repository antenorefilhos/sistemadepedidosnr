import { Controller, Get, Post, Body, Param, Put, Delete, Query, UseGuards, Patch, Req, NotFoundException } from '@nestjs/common'
import { cached } from '../../common/memory-cache'
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiQuery, ApiBearerAuth } from '@nestjs/swagger'
import { ProductsService } from './products.service'
import { CreateProductDto } from './dto/create-product.dto'
import { UpdateProductDto } from './dto/update-product.dto'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { RolesGuard } from '../../common/guards/roles.guard'
import { TenantAccessGuard } from '../../common/guards/tenant-access.guard'
import { PermissionGuard } from '../../common/guards/permission.guard'
import { Roles } from '../../common/decorators/roles.decorator'
import { RequirePermission } from '../../common/decorators/require-permission.decorator'
import { getTenantContext, TenantContextRequest } from '../../common/tenant/tenant-context'
import { RelaxedThrottle } from '../../common/decorators/relaxed-throttle.decorator'

@ApiTags('Products')
@RelaxedThrottle()
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar produtos (Admin)',
    description: 'Retorna lista paginada e buscável de todos os produtos (requer autenticação de admin).',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Número da página' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Itens por página' })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Buscar por nome ou SKU' })
  @ApiQuery({ name: 'classification01', required: false, type: String, description: 'Filtro classificação 01' })
  @ApiQuery({ name: 'classification02', required: false, type: String, description: 'Filtro classificação 02' })
  @ApiQuery({ name: 'classification03', required: false, type: String, description: 'Filtro classificação 03' })
  @ApiQuery({ name: 'classification04', required: false, type: String, description: 'Filtro classificação 04' })
  @ApiResponse({
    status: 200,
    description: 'Lista de produtos',
    schema: {
      example: {
        data: [
          {
            id: '1',
            name: 'Produto 1',
            sku: 'SKU001',
            ean: '1234567890',
            price: 100.0,
            quantity: 10,
          },
        ],
        pagination: { page: 1, limit: 10, total: 50 },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Acesso negado (não é admin)' })
  async findAllAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('classification01') classification01?: string,
    @Query('classification02') classification02?: string,
    @Query('classification03') classification03?: string,
    @Query('classification04') classification04?: string,
    @Query('outOfStock') outOfStock?: string,
    @Query('inactive') inactive?: string,
    @Query('uncategorized') uncategorized?: string,
    @Req() req?: TenantContextRequest,
  ) {
    return this.productsService.findAllAdmin(
      Number(page) || 1,
      Number(limit) || 10,
      search,
      classification01,
      classification02,
      classification03,
      classification04,
      outOfStock === 'true',
      inactive === 'true',
      uncategorized === 'true',
      req ? getTenantContext(req) : undefined,
    )
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/catalog')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Catalogo do admin: situacao no site com motivo, contagem por aba e ultimo sync' })
  catalogAdmin(
    @Query('tab') tab?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('id') id?: string,
  ) {
    return this.productsService.catalogAdmin({ tab, search, category, page: Number(page) || 1, limit: Number(limit) || 50, id })
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/turnover-report')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Giro de produto: o que já vendeu, quanto e há quanto tempo não vende' })
  getTurnoverReport() {
    return this.productsService.getTurnoverReport()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch('admin/:id/site')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ajustes do site que o sync respeita: ocultar/sempre a venda, categoria, nome no site' })
  updateSiteSettings(
    @Param('id') id: string,
    @Body()
    body: {
      visibility?: 'ERP' | 'OCULTO' | 'SEMPRE'
      visibilityUntil?: string | null
      categoryId?: string | null
      displayName?: string | null
      saleWeekdays?: number[]
      wineProfile?: unknown
    },
    @Req() req: TenantContextRequest,
  ) {
    return this.productsService.updateSiteSettings(id, body || {}, req.user?.id)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/:id/return-to-site')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Voltar para o site: fixa por 30/60/90 dias um produto que a API tirou por giro lento' })
  returnToSite(@Param('id') id: string, @Body() body: { days?: number }, @Req() req: TenantContextRequest) {
    const user = req.user as { id?: string; name?: string; email?: string } | undefined
    return this.productsService.returnToSite(id, body?.days, { id: user?.id, name: user?.name, email: user?.email })
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Delete('admin/:id/return-to-site')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Desfaz o "voltar para o site": o produto volta a seguir a regra normal da API' })
  undoReturnToSite(@Param('id') id: string, @Req() req: TenantContextRequest) {
    return this.productsService.undoReturnToSite(id, { id: (req.user as { id?: string } | undefined)?.id })
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/mercadological-tree')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Árvore mercadológica Solidcom (Admin)',
    description: 'Retorna os níveis classificacao01..04 para filtros e gestão no admin.',
  })
  @ApiResponse({
    status: 200,
    description: 'Árvore mercadológica agrupada',
  })
  async getMercadologicalTree() {
    return this.productsService.getMercadologicalTree()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/taxonomy/sync')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sincronizar taxonomia de produtos',
    description: 'Atualiza categorias de produtos a partir das classificações e garante categorias CMS correspondentes.',
  })
  @ApiResponse({
    status: 200,
    description: 'Taxonomia sincronizada com sucesso',
  })
  async syncTaxonomy() {
    return this.productsService.syncTaxonomyFromProducts()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/availability-metrics')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Métricas de disponibilidade dos produtos',
    description: 'Retorna indicadores de estoque e disponibilidade para monitoramento operacional no admin.',
  })
  @ApiResponse({
    status: 200,
    description: 'Métricas carregadas com sucesso',
  })
  async getAvailabilityMetrics() {
    return this.productsService.getAvailabilityMetrics()
  }

  @Get()
  @ApiOperation({
    summary: 'Listar produtos (Público)',
    description: 'Retorna lista de produtos disponíveis para clientes.',
  })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Buscar por nome' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Página' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Itens por página (máx 100)' })
  @ApiQuery({ name: 'category', required: false, type: String, description: 'Filtrar por categoria' })
  @ApiQuery({ name: 'minPrice', required: false, type: Number, description: 'Preço mínimo' })
  @ApiQuery({ name: 'maxPrice', required: false, type: Number, description: 'Preço máximo' })
  @ApiResponse({
    status: 200,
    description: 'Lista de produtos paginada',
  })
  @ApiQuery({ name: 'classification01', required: false, type: String, description: 'Filtro mercadologico nivel 1' })
  @ApiQuery({ name: 'classification02', required: false, type: String, description: 'Filtro mercadologico nivel 2' })
  @ApiQuery({ name: 'classification03', required: false, type: String, description: 'Filtro mercadologico nivel 3' })
  @ApiQuery({ name: 'classification04', required: false, type: String, description: 'Filtro mercadologico nivel 4' })
  @ApiQuery({ name: 'tag', required: false, type: String, description: 'Filtrar por tag (ex.: churrasco-nobre, usado pelo "Ver tudo" das Vitrines Inteligentes)' })
  async findAll(
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('category') category?: string,
    @Query('cat') cat?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('classification01') classification01?: string,
    @Query('classification02') classification02?: string,
    @Query('classification03') classification03?: string,
    @Query('classification04') classification04?: string,
    @Query('tag') tag?: string,
    @Req() req?: TenantContextRequest,
    @Query('sort') sort?: string,
    @Query('onSale') onSale?: string,
    @Query('section') section?: string,
  ) {
    const context = req ? getTenantContext(req) : undefined
    const args = [
      search, Number(page) || 1, Number(limit) || 80, category || cat,
      minPrice ? Number(minPrice) : undefined, maxPrice ? Number(maxPrice) : undefined,
      classification01, classification02, classification03, classification04,
    ] as const
    const options = { sort, onSale: onSale === '1' || onSale === 'true', section }
    // Listagem publica, igual para todo cliente: 30 s em memoria (a Home e o
    // Mercado pediam o mesmo catalogo a cada visita, disputando o processo).
    const key = `products:list:${JSON.stringify([...args, context?.tenantId, context?.storeId, tag, options])}`
    return cached(key, 30_000, () => this.productsService.findAll(...args, context, tag, options))
  }

  @Get('sections')
  @ApiOperation({
    summary: 'Secoes de um departamento (Publico)',
    description: 'Secoes (categoria e-commerce) dos produtos que o site mostra no departamento, com a contagem -- chips do Mercado.',
  })
  @ApiQuery({ name: 'category', required: true, type: String })
  async getSections(@Query('category') category?: string, @Query('cat') cat?: string) {
    return this.productsService.getSections(category || cat)
  }

  @Get('mercadological-tree')
  @ApiOperation({
    summary: 'Arvore mercadologica publica',
    description: 'Retorna classificacao01..04 para filtros do Mercado no storefront.',
  })
  @ApiResponse({ status: 200, description: 'Arvore mercadologica publica' })
  async getMercadologicalTreePublic() {
    return this.productsService.getMercadologicalTree()
  }

  @Get('promotions')
  @ApiOperation({
    summary: 'Produtos em promocao ativa (Publico)',
    description: 'Retorna todos os produtos com preco promocional ativo, sem paginacao.',
  })
  @ApiResponse({ status: 200, description: 'Lista de produtos em promocao' })
  async findPromotions(@Req() req?: TenantContextRequest) {
    const context = req ? getTenantContext(req) : undefined
    return cached(`products:promotions:${context?.tenantId}:${context?.storeId}`, 30_000, () => this.productsService.findPromotions(context))
  }

  @Get('suggest')
  @ApiOperation({
    summary: 'Sugestões de busca',
    description: 'Retorna sugestões rápidas de produtos para autocomplete.',
  })
  @ApiQuery({ name: 'q', required: true, type: String, description: 'Termo parcial digitado' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Máximo de sugestões' })
  @ApiResponse({
    status: 200,
    description: 'Sugestões de busca',
    schema: { example: { data: ['ABACATE kg', 'ABOBORA CABOTIA kg'] } },
  })
  async suggest(@Query('q') query: string, @Query('limit') limit?: string) {
    return this.productsService.suggest(query, Number(limit) || 6)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/reindex-search')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Reindexar busca inteligente',
    description: 'Recria o índice de produtos no MeiliSearch.',
  })
  @ApiResponse({
    status: 200,
    description: 'Reindexação concluída',
  })
  async reindexSearch() {
    return this.productsService.reindexSearch()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('sync')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sincronizar com ERP Solidcom',
    description: 'Busca produtos do ERP Solidcom e sincroniza com o banco de dados.',
  })
  @ApiResponse({
    status: 200,
    description: 'Sincronização concluída',
    schema: {
      example: {
        success: true,
        message: 'Sincronização realizada',
        syncedCount: 15,
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async syncERPGet() {
    return this.productsService.syncFromERP()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('analytics/top')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Produtos mais vendidos',
    description: 'Retorna os produtos mais vendidos ordenados por quantidade ou receita.',
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Quantidade máxima de produtos' })
  @ApiResponse({
    status: 200,
    description: 'Top produtos',
    schema: {
      example: [
        {
          id: '1',
          name: 'Produto 1',
          totalQuantity: 150,
          totalRevenue: 15000.0,
        },
      ],
    },
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async getTopProducts(@Query('limit') limit?: string) {
    return this.productsService.getTopProductsAnalytics(Number(limit) || 5)
  }

  @Get(':id/substitutes')
  @ApiOperation({
    summary: 'Substitutos do produto',
    description: 'Retorna substitutos ativos configurados para ruptura ou checkout.',
  })
  async getSubstitutes(@Param('id') id: string, @Req() req?: TenantContextRequest) {
    return this.productsService.getSubstitutes(id, req ? getTenantContext(req) : undefined)
  }

  @Get(':id/recommendations')
  @ApiOperation({
    summary: 'Produtos recomendados',
    description: 'Retorna produtos frequentemente comprados juntos com este produto (upselling inteligente).',
  })
  @ApiParam({ name: 'id', type: String, description: 'ID do produto de referência' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Máximo de recomendações (padrão: 6)' })
  @ApiResponse({ status: 200, description: 'Lista de produtos recomendados' })
  async getRecommendations(@Param('id') id: string, @Query('limit') limit?: string) {
    return this.productsService.getRecommendations(id, Number(limit) || 6)
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Obter produto por ID',
    description: 'Retorna os detalhes de um produto específico.',
  })
  @ApiParam({ name: 'id', type: String, description: 'ID do produto' })
  @ApiResponse({
    status: 200,
    description: 'Detalhes do produto',
  })
  @ApiResponse({
    status: 404,
    description: 'Produto não encontrado',
  })
  async findOne(@Param('id') id: string, @Req() req?: TenantContextRequest) {
    // JON-31: achado na varredura de 09/09/2026 -- produto inexistente
    // devolvia 200 com corpo vazio em vez de 404, inconsistente com
    // /products/:id/substitutes (que ja tratava certo).
    const product = await this.productsService.findOne(id, req ? getTenantContext(req) : undefined)
    if (!product) throw new NotFoundException('Produto não encontrado.')
    return product
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Criar produto (Admin)',
    description: 'Cria um novo produto no sistema.',
  })
  @ApiResponse({
    status: 201,
    description: 'Produto criado com sucesso',
  })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos',
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async createAdmin(@Body() createProductDto: CreateProductDto, @Req() req?: TenantContextRequest) {
    return this.productsService.create(createProductDto, req ? getTenantContext(req) : undefined)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post()
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Criar produto',
    description: 'Cria um novo produto (requer autenticação de admin).',
  })
  @ApiResponse({
    status: 201,
    description: 'Produto criado com sucesso',
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async create(@Body() createProductDto: CreateProductDto, @Req() req?: TenantContextRequest) {
    return this.productsService.create(createProductDto, req ? getTenantContext(req) : undefined)
  }

  @UseGuards(JwtAuthGuard, TenantAccessGuard, RolesGuard, PermissionGuard)
  @Roles('admin')
  @RequirePermission('pricing.write')
  @Put(':id')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Atualizar produto',
    description: 'Atualiza os dados de um produto existente.',
  })
  @ApiParam({ name: 'id', type: String, description: 'ID do produto' })
  @ApiResponse({
    status: 200,
    description: 'Produto atualizado com sucesso',
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado' })
  async update(@Param('id') id: string, @Body() updateProductDto: UpdateProductDto, @Req() req?: TenantContextRequest) {
    return this.productsService.update(id, updateProductDto, req ? getTenantContext(req) : undefined)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Delete(':id')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Deletar produto',
    description: 'Remove um produto do sistema.',
  })
  @ApiParam({ name: 'id', type: String, description: 'ID do produto' })
  @ApiResponse({
    status: 200,
    description: 'Produto deletado com sucesso',
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  @ApiResponse({ status: 404, description: 'Produto não encontrado' })
  async remove(@Param('id') id: string) {
    return this.productsService.remove(id)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('sync')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sincronizar com ERP (POST)',
    description: 'Trigga a sincronização com ERP Solidcom.',
  })
  @ApiResponse({
    status: 200,
    description: 'Sincronização iniciada',
  })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async syncERP() {
    return this.productsService.syncFromERP()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/sync')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sincronizar com ERP em background (assincrono)',
    description:
      'Dispara o sync completo em background e retorna na hora -- o sync sincrono (via POST /sync) ' +
      'estoura timeout 504 do Nginx porque o catalogo inteiro leva ~190s. Use GET /admin/sync/status ' +
      'pra saber quando terminou.',
  })
  @ApiResponse({ status: 200, description: 'Job iniciado (ou ja em andamento)' })
  async syncERPBackground() {
    return this.productsService.startSyncInBackground()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/sync/status')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Status do job de sync manual em background' })
  async syncERPBackgroundStatus() {
    return this.productsService.getSyncStatus()
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('sync/incremental')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sincronizar so as alteracoes recentes do ERP',
    description:
      'Aplica apenas o que o Solidcom alterou na janela recente (~2s, contra ~190s do sync completo) ' +
      'e devolve as mudancas comerciais detectadas: produto novo, preco alterado, promocao criada/alterada/encerrada.',
  })
  @ApiQuery({ name: 'hours', required: false, description: 'Tamanho da janela em horas (default 2)' })
  @ApiResponse({ status: 200, description: 'Alteracoes aplicadas' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async syncERPIncremental(@Query('hours') hours?: string) {
    const parsed = Number(hours)
    const window = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 720) : 2
    return this.productsService.syncRecentFromERP(window)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Post('sync/promotions')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Reconciliar promocoes contra o ERP',
    description:
      'Confere no Solidcom, produto a produto, cada promocao que esta no ar e encerra as que nao existem mais no PDV.',
  })
  @ApiResponse({ status: 200, description: 'Promocoes reconciliadas' })
  @ApiResponse({ status: 401, description: 'Não autenticado' })
  async reconcilePromotions() {
    return this.productsService.reconcilePromotions()
  }
}
