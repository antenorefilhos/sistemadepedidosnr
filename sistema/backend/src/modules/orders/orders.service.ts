import { FraudService } from '../fraud/fraud.service'
import { loadHoursConfig, promoDayFor } from '../../common/promo-day'
import { isStoreOpen } from '../../common/picking-alert'
import { isPrivateIp } from '../../common/real-client-ip'
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { CUSTOMER_SAFE_SELECT } from '../../common/customer-safe-select'
import { createHash, randomUUID } from 'crypto'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../../common/prisma.service'
import { resolveDateRange } from '../../common/date-range.util'
import { WhatsAppDispatchResult, WhatsAppService } from '../../modules/notifications/whatsapp.service'
import { NotificationsService } from '../../modules/notifications/notifications.service'
import { FreeShippingReason, InternalOrderContract } from '../integrations/dto/order-contract.dto'
import { IntegrationsService } from '../integrations/integrations.service'
import { AntenorApiService } from '../integrations/antenor-api.service'
import { OrderOrchestrationService } from '../integrations/order-orchestration.service'
import { CreateOrderDto } from './dto/create-order.dto'
import { UpdateOrderDto } from './dto/update-order.dto'
import { INVOICED_EARLY } from '../../common/cashier-status'
import { orderTotal } from '../../common/order-total'
import { MILESTONE_EVENTS, orderMilestones, receiptCheck, pickerNames, earlyReceipt, RECEIPT_REVIEWED, receiptReviewHolds } from './order-insights'
import { AuditLogService } from '../audit-log/audit-log.service'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'
import { InventoryService } from '../inventory/inventory.service'
import { PricingService } from '../pricing/pricing.service'
import { PublicApiService } from '../public-api/public-api.service'
import { BrandService } from '../brand/brand.service'
import { resolveEffectiveFractional } from '../../common/fractional.util'

type OrderWithRelations = Prisma.OrderGetPayload<{
  include: {
    customer: { select: typeof CUSTOMER_SAFE_SELECT }
    items: { include: { product: true } }
  }
}>

export interface CreateOrderResult {
  order: OrderWithRelations
  whatsapp: WhatsAppDispatchResult | null
}

type OrderTenantContext = Pick<TenantContext, 'tenantId' | 'storeId'>

type OrderOmsActor = {
  actorType?: string
  actorId?: string
}

type AdminOrderFilters = {
  status?: string
  paymentStatus?: string
  customerId?: string
  productId?: string
  limit?: number
  /** 'summary': so os campos da lista do admin (a lista completa trazia o produto inteiro de cada item: 336 KB para 33 pedidos). */
  view?: string
}

// Status que existem no fluxo. Qualquer outro texto e recusado (antes o
// admin gravava qualquer string).
export const ORDER_STATUSES = new Set([
  'PENDING', 'PAYMENT_PENDING', 'CONFIRMED', 'PICKING_PENDING', 'PICKING', 'WAITING_CUSTOMER_SUBSTITUTION',
  'CONFERENCE_PENDING', 'PACKING', 'READY_FOR_CHECKOUT', 'READY_FOR_PICKUP', 'READY_FOR_DELIVERY',
  'OUT_FOR_DELIVERY', 'DELIVERED', 'COMPLETED', 'PARTIALLY_CANCELLED', 'CANCELLED', 'REFUNDED', 'FAILED_SYNC',
])

/** Proximo passo depois do caixa: entrega vira entregue; retirada (ou entregue) vira concluido. */
export function finishStatusAfter(status: string): 'DELIVERED' | 'COMPLETED' | null {
  if (status === 'READY_FOR_DELIVERY' || status === 'OUT_FOR_DELIVERY') return 'DELIVERED'
  if (status === 'READY_FOR_PICKUP' || status === 'DELIVERED') return 'COMPLETED'
  return null
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name)

  constructor(
    private prisma: PrismaService,
    private whatsappService: WhatsAppService,
    private auditLogService: AuditLogService,
    private orderOrchestrationService: OrderOrchestrationService,
    private integrationsService: IntegrationsService,
    private notificationsService: NotificationsService,
    private inventoryService: InventoryService,
    private pricingService: PricingService,
    private publicApiService: PublicApiService,
    private brandService: BrandService,
    private antenorApi: AntenorApiService,
    @Optional() private fraud?: FraudService,
  ) {}

  // JON-184: mesma logica de CheckoutService.resolveClubMembership -- precisa
  // rodar identico aqui pro 3o quote() (create()) nao divergir do 1o/2o
  // (buildQuote) e disparar PRICE_DIVERGED por causa de isClubMember.
  private async resolveClubMembership(tenantId: string, customerId?: string): Promise<boolean> {
    if (!customerId || !this.antenorApi.isConfigured()) return false
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, tenantId }, select: { cpf: true } })
    if (!customer?.cpf) return false
    try {
      const fidelidade = await this.antenorApi.getFidelidade(customer.cpf)
      return Boolean(fidelidade?.clubeFidelidade)
    } catch {
      return false
    }
  }

  async getSalesAnalytics(period: string) {
    const days = period === 'month' ? 30 : period === 'day' ? 1 : 7
    const start = new Date()
    start.setDate(start.getDate() - (days - 1))
    start.setHours(0, 0, 0, 0)

    const orders = await this.prisma.order.findMany({
      where: {
        createdAt: { gte: start },
      },
      select: {
        createdAt: true,
        total: true,
      },
      orderBy: { createdAt: 'asc' },
    })

    const byDay = new Map<string, { date: string; total: number; orders: number }>()

    for (let i = 0; i < days; i += 1) {
      const current = new Date(start)
      current.setDate(start.getDate() + i)
      const key = current.toISOString().slice(0, 10)
      byDay.set(key, { date: key, total: 0, orders: 0 })
    }

    for (const order of orders) {
      const key = order.createdAt.toISOString().slice(0, 10)
      const bucket = byDay.get(key)
      if (!bucket) continue

      bucket.total += order.total
      bucket.orders += 1
    }

    return {
      period,
      data: Array.from(byDay.values()),
    }
  }

  async getStatusAnalytics() {
    const grouped = await this.prisma.order.groupBy({
      by: ['status'],
      _count: {
        _all: true,
      },
    })

    const total = grouped.reduce((acc, item) => acc + item._count._all, 0)

    return {
      total,
      data: grouped.map((item) => ({
        status: item.status,
        count: item._count._all,
      })),
    }
  }

  async getRevenueAnalytics() {
    const now = new Date()

    const startToday = new Date(now)
    startToday.setHours(0, 0, 0, 0)

    const startYesterday = new Date(startToday)
    startYesterday.setDate(startYesterday.getDate() - 1)

    const startWeek = new Date(now)
    startWeek.setDate(startWeek.getDate() - 6)
    startWeek.setHours(0, 0, 0, 0)

    const startPrevWeek = new Date(startWeek)
    startPrevWeek.setDate(startPrevWeek.getDate() - 7)

    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    const startPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)

    const endPrevMonth = new Date(startMonth)
    endPrevMonth.setMilliseconds(-1)

    const [todayAgg, yesterdayAgg, weekAgg, prevWeekAgg, monthAgg, prevMonthAgg] = await Promise.all([
      this.prisma.order.aggregate({ where: { createdAt: { gte: startToday } }, _sum: { total: true } }),
      this.prisma.order.aggregate({
        where: { createdAt: { gte: startYesterday, lt: startToday } },
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({ where: { createdAt: { gte: startWeek } }, _sum: { total: true } }),
      this.prisma.order.aggregate({
        where: { createdAt: { gte: startPrevWeek, lt: startWeek } },
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({ where: { createdAt: { gte: startMonth } }, _sum: { total: true } }),
      this.prisma.order.aggregate({
        where: { createdAt: { gte: startPrevMonth, lte: endPrevMonth } },
        _sum: { total: true },
      }),
    ])

    const today = todayAgg._sum.total || 0
    const yesterday = yesterdayAgg._sum.total || 0
    const week = weekAgg._sum.total || 0
    const prevWeek = prevWeekAgg._sum.total || 0
    const month = monthAgg._sum.total || 0
    const prevMonth = prevMonthAgg._sum.total || 0

    const percentage = (current: number, previous: number) => {
      if (previous === 0) {
        return current > 0 ? 100 : 0
      }
      return Number((((current - previous) / previous) * 100).toFixed(2))
    }

    return {
      today,
      week,
      month,
      delta: {
        todayVsYesterday: percentage(today, yesterday),
        weekVsPreviousWeek: percentage(week, prevWeek),
        monthVsPreviousMonth: percentage(month, prevMonth),
      },
    }
  }

  // ── Phase 17: Analytics Pro ─────────────────────────────────

  /**
   * Receita por categoria de produto
   */
  async getCategoryRevenue() {
    const items = await this.prisma.orderItem.findMany({
      include: { product: { select: { category: true } } },
    })

    const map = new Map<string, { revenue: number; orders: Set<string> }>()
    for (const item of items) {
      const cat = item.product?.category || 'GERAL'
      if (!map.has(cat)) map.set(cat, { revenue: 0, orders: new Set() })
      const bucket = map.get(cat)!
      bucket.revenue += item.subtotal
      bucket.orders.add(item.orderId)
    }

    return [...map.entries()]
      .map(([category, v]) => ({
        category,
        revenue: Number(v.revenue.toFixed(2)),
        orders: v.orders.size,
      }))
      .sort((a, b) => b.revenue - a.revenue)
  }

  /**
   * Mapa de calor: receita por hora do dia × dia da semana
   */
  async getRevenueHeatmap() {
    const start = new Date()
    start.setDate(start.getDate() - 89) // ~3 meses
    start.setHours(0, 0, 0, 0)

    const orders = await this.prisma.order.findMany({
      where: { createdAt: { gte: start } },
      select: { createdAt: true, total: true },
    })

    const map = new Map<string, number>()
    for (const order of orders) {
      const d = order.createdAt
      const key = `${d.getDay()}-${d.getHours()}`
      map.set(key, (map.get(key) || 0) + order.total)
    }

    return [...map.entries()].map(([key, total]) => {
      const [day, hour] = key.split('-').map(Number)
      return { dayOfWeek: day, hourOfDay: hour, total: Number(total.toFixed(2)) }
    })
  }
  // ────────────────────────────────────────────────────────────

  async findAll(customerId?: string, context?: Partial<OrderTenantContext>) {
    const scopedWhere = tenantStoreWhere(context)
    const where = {
      ...scopedWhere,
      ...(customerId ? { customerId } : {}),
    }

    const orders = await this.prisma.order.findMany({
      where: Object.keys(where).length > 0 ? where : undefined,
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
        // JON-12: tela de conta precisa mostrar DAV, tipo de entrega,
        // endereco usado e se ja foi entregue -- sem isso o cliente so via
        // status generico e id interno, sem visao real do pedido concluido.
        deliveryStops: { select: { status: true, deliveredAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
    return this.attachSentSuggestions(orders)
  }

  /**
   * Trocas que o separador ja mandou ao cliente (08/10/2026): em Minha conta
   * ele aceita ou recusa sem depender do WhatsApp. Rascunho do separador
   * (sem sentAt) e sugestao apagada nao aparecem.
   */
  private async attachSentSuggestions<T extends { id: string }>(orders: T[]) {
    if (!orders.length) return orders
    const suggestions = await this.prisma.substitutionSuggestion.findMany({
      where: { orderId: { in: orders.map((o) => o.id) }, sentAt: { not: null }, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, orderId: true, orderItemId: true, productId: true, quantity: true, unitPrice: true, status: true, sentAt: true, decidedAt: true, decidedBy: true },
    })
    if (!suggestions.length) return orders
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...new Set(suggestions.map((s) => s.productId))] } },
      select: { id: true, name: true, ean: true, unit: true, isFractional: true },
    })
    const productById = new Map(products.map((p) => [p.id, p]))
    return orders.map((o) => ({
      ...o,
      substitutionSuggestions: suggestions
        .filter((s) => s.orderId === o.id)
        .map((s) => ({ ...s, quantity: Number(s.quantity), unitPrice: Number(s.unitPrice), product: productById.get(s.productId) || null })),
    }))
  }

  async findOne(id: string, context?: Partial<OrderTenantContext>) {
    const scopedWhere = tenantStoreWhere(context)
    const include = {
      customer: { select: CUSTOMER_SAFE_SELECT },
      items: { include: { product: true } },
    }

    if (Object.keys(scopedWhere).length > 0) {
      return this.prisma.order.findFirst({
        where: { id, ...scopedWhere },
        include,
      })
    }

    return this.prisma.order.findUnique({
      where: { id },
      include,
    })
  }

  /** O pedido ja esta gravado: falha aqui nunca pode derrubar a compra. */
  private async notifyTeamOfArrival(order: { id: string; createdAt: Date; scheduledFor: Date | null; items: unknown[] }) {
    try {
      if (!isStoreOpen(await loadHoursConfig(this.prisma), order.createdAt)) return
      await this.notificationsService.notifyPickingTeamNewOrder(order.id, order.items.length, order.scheduledFor)
    } catch {
      // sem push o pedido continua na lista da separacao e no Notificador
    }
  }

  async create(createOrderDto: CreateOrderDto): Promise<CreateOrderResult> {
    const {
      customerId,
      items,
      delivery,
      paymentMethod,
      notes,
      changeAmount,
      deviceId,
      couponCode,
      deliveryAddressId,
      clientIp,
      tenantId: rawTenantId,
      storeId: rawStoreId,
      channel: rawChannel,
      fulfillmentType: rawFulfillmentType,
      deliveryAreaId,
      deliverySnapshot,
      expectedTotal,
      deviceFingerprint,
      deviceAutomation,
      clientCountry,
      ageConfirmed,
    } = createOrderDto
    const tenantId = rawTenantId || DEFAULT_TENANT_ID
    const storeId = rawStoreId || DEFAULT_STORE_ID
    const channel = this.normalizeCode(rawChannel, 'STOREFRONT')
    const fulfillmentType = this.normalizeCode(rawFulfillmentType, 'DELIVERY')

    const idempotency = await this.beginCreateOrderIdempotency(createOrderDto)
    if (idempotency.order) {
      return { order: idempotency.order, whatsapp: null }
    }

    if (!Array.isArray(items) || items.length === 0) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException('Pedido deve conter ao menos um item.')
    }

    // JON-46 (Auditoria 360): confirmSession so mandava productId/quantity
    // -- a recusa de substituicao que o cliente escolheu no carrinho se
    // perdia aqui, e o pedido nascia com substitutionPolicy='ALLOW' pra
    // todo item (linha mais abaixo, na criacao do OrderItem).
    const substitutionByProductId = new Map(
      items.map((item) => [item.productId, item.substitutionPolicy === 'DENY' ? 'DENY' : 'ALLOW']),
    )

    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, tenantId } })
    if (!customer) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException('Cliente do pedido nao encontrado.')
    }

    const address = deliveryAddressId
      ? await this.prisma.address.findFirst({ where: { id: deliveryAddressId, tenantId } })
      : await this.prisma.address.findFirst({ where: { tenantId, customerId, isDefault: true } })

    if (deliveryAddressId && (!address || address.customerId !== customerId)) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException('Endereco de entrega nao encontrado para o cliente.')
    }


    const deliveryAmount = typeof delivery === 'number' ? delivery : 0
    if (!Number.isFinite(deliveryAmount) || deliveryAmount < 0) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException('Taxa de entrega invalida.')
    }

    // JON-187: mesma data usada em CheckoutService.buildQuote() (que roda
    // antes desta chamada, no fluxo real de checkout) -- scheduledFor tem
    // prioridade quando o cliente agendou; senao usa o windowStart do slot
    // ASAP que veio no deliverySnapshot. Sem nenhum dos dois (pedido criado
    // fora do checkout, ex.: admin), promocao vale sempre como antes.
    // Mesmo dia que o checkout usou (promoDayFor): o agendado, ou o da entrega
    // de um pedido feito agora pelo horario da loja (02/10/2026).
    const deliveryDate = await promoDayFor(this.prisma, createOrderDto.scheduledFor)

    const isClubMember = await this.resolveClubMembership(tenantId, customerId)

    let quote
    try {
      quote = await this.pricingService.quote({
        tenantId,
        storeId,
        channel,
        customerId,
        couponCode,
        deliveryAmount,
        deliveryDate,
        isClubMember,
        items,
      })
    } catch (error) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw error
    }

    const subtotal = quote.subtotal
    const discountAmount = quote.discountAmount
    const quotedDeliveryAmount = quote.deliveryAmount
    const total = quote.total

    // JON-47 (Auditoria 360): este e o TERCEIRO quote do mesmo checkout (ver
    // comentario em CLAUDE.md sobre buildQuote/confirmSession/create). O
    // confirmSession ja compara o preco exibido contra o dele proprio, mas
    // nunca repassava esse total aprovado pra ca -- promocao/ERP mudando o
    // preco entre a confirmacao e esta gravacao passava batido, cobrando
    // valor diferente do que o cliente viu e aprovou.
    if (expectedTotal != null && Number.isFinite(expectedTotal) && Math.abs(total - expectedTotal) > 0.01) {
      await this.prisma.fraudLog.create({
        data: { tenantId, storeId, vector: 'PRICE_DIVERGED', value: `expected:${expectedTotal};actual:${total}`, customerId },
      }).catch(() => null)
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException(
        'O preco do pedido mudou entre a confirmacao e a gravacao (promocao ou produto pode ter sido atualizado). Revise o pedido antes de confirmar.',
      )
    }

    // AEF-062 (29/10/2026): mesma checagem do CheckoutService.getBlockers,
    // repetida aqui porque create() e o ponto que realmente grava o pedido --
    // chamada direta (fora do fluxo de checkout) nao passa pelo blocker.
    const ageVerificationRequired = quote.items.some((item) => item.requiresAgeVerification)
    if (ageVerificationRequired && !ageConfirmed) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw new BadRequestException('É necessário confirmar que você tem 18 anos ou mais para levar bebida alcoólica/tabacaria.')
    }

    // ── Anti-fraude: frete grátis no primeiro pedido ──────────────────
    // Roda depois do quote de proposito: precisa do subtotal real pra saber
    // se o frete zero foi merecido pela regra de valor minimo da zona. Sem
    // isso, cliente recorrente que atinge o valor minimo era barrado.
    const freeShippingEarned = await this.isFreeShippingEarnedByZone(
      { tenantId, storeId },
      deliveryAreaId,
      subtotal,
    )

    if (!freeShippingEarned) {
      if (fulfillmentType === 'DELIVERY' && (delivery === 0 || delivery == null)) {
        // Primeira compra por PESSOA (01/10/2026): mesmo aparelho, e-mail ou
        // endereco de quem ja comprou nao ganha de novo (FraudService.firstPurchase).
        const check = this.fraud
          ? await this.fraud.firstPurchase(tenantId, customerId, deliveryAddressId || address?.id || null)
          : { eligible: true }
        if (!check.eligible) {
          await this.fraud?.logEvent(tenantId, 'FIRST_PURCHASE', 'frete gratis', customerId)
          await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
          throw new BadRequestException('Frete grátis disponível apenas no primeiro pedido.')
        }
      }
    }

    // ── Antifraude (01/10/2026) ──────────────────────────────────────
    // Identificador bloqueado (CPF, WhatsApp, e-mail, aparelho) nao fecha
    // pedido nem com conta nova; os demais ganham nota de risco com motivos --
    // HIGH vira "ligar antes de separar" na separacao e no admin.
    const fraudCtx = {
      deviceId: deviceId || null,
      fingerprint: deviceFingerprint || null,
      automation: Boolean(deviceAutomation),
      ip: clientIp && !isPrivateIp(clientIp) ? clientIp : null,
      country: clientCountry || null,
    }
    if (this.fraud) {
      const match = await this.fraud.blockedReason(tenantId, customer, fraudCtx)
      if (match) {
        // 16/10/2026: guarda qual identificador bateu no bloqueio e o
        // aparelho/IP usados -- antes so registrava "pedido", sem saber quem.
        await this.fraud.logEvent(tenantId, 'BLOCKED', 'pedido', customerId, null, {
          matchedKind: match.kind,
          matchedValue: match.value,
          device: { deviceId: fraudCtx.deviceId, ip: fraudCtx.ip, country: fraudCtx.country },
        }, fraudCtx)
        await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
        throw new ForbiddenException('Não foi possível concluir o pedido. Fale com a loja pelo WhatsApp.')
      }
    }
    const risk = this.fraud
      ? await this.fraud.assessOrder({ tenantId, customerId, ctx: fraudCtx, total: quote.total }).catch(() => null)
      : null

    // Pedido sem pagamento online a esperar ja nasce CONFIRMED, pronto pra
    // separacao.
    //
    // Ate 04/09/2026 nascia sempre PENDING, e nada o promovia: CONFIRMED so
    // era gravado pelo webhook do gateway -- que nunca dispara com pagamento
    // na entrega (dinheiro, PIX e cartao acontecem na porta do cliente) -- ou
    // por um PATCH manual no admin. Como `picking.service.searchOrders` lista
    // somente CONFIRMED/PICKING_PENDING, o pedido nunca chegava ao separador:
    // a jornada nao travava no meio, ela nunca comecava.
    //
    // PENDING nunca foi etapa de decisao da loja. O kanban do admin continua
    // permitindo mover o pedido a mao.
    const aguardaPagamentoOnline = this.requiresOnlinePaymentAuthorization({
      paymentMethod: paymentMethod || 'CASH',
      paymentStatus: 'UNPAID',
    })
    const orderStatus = aguardaPagamentoOnline ? 'PENDING' : 'CONFIRMED'
    const itemsWithPrices = quote.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    }))
    const orchestrationItems = quote.items.map((item) => ({
      productId: item.productId,
      productName: item.name || null,
      ean: item.ean || null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
      scannedCode: items.find((input) => input.productId === item.productId)?.scannedCode || null,
    }))

    // Combine notes and changeAmount for storage
    let finalNotes = notes || ''
    if (changeAmount) {
      finalNotes = finalNotes
        ? `${finalNotes} (Troco para: ${changeAmount})`
        : `Troco para: ${changeAmount}`
    }

    if (couponCode && discountAmount > 0) {
      finalNotes = finalNotes
        ? `${finalNotes} (Cupom: ${couponCode.toUpperCase()})`
        : `Cupom: ${couponCode.toUpperCase()}`
    }

    const orderId = `order_${randomUUID()}`
    try {
      await this.inventoryService.reserveForCheckout({
        tenantId,
        storeId,
        orderId,
        cartId: idempotency.recordId,
        items: itemsWithPrices.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      })
    } catch (error) {
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw error
    }

    const order = await this.prisma.order.create({
      data: {
        id: orderId,
        customerId,
        tenantId,
        storeId,
        subtotal,
        delivery: quotedDeliveryAmount,
        discount: discountAmount,
        total,
        approvedSubtotal: subtotal,
        approvedTotal: total,
        channel,
        fulfillmentType,
        scheduledFor: createOrderDto.scheduledFor ? new Date(createOrderDto.scheduledFor) : null,
        deliveryAreaId: deliveryAreaId || null,
        status: orderStatus,
        paymentMethod: paymentMethod || 'CASH',
        notes: finalNotes || null,
        deviceId,
        clientIp,
        deviceFingerprint: deviceFingerprint || null,
        clientCountry: clientCountry || null,
        ageVerificationRequired,
        ageVerificationConfirmedAt: ageVerificationRequired ? new Date() : null,
        ...(risk ? { riskScore: risk.score, riskLevel: risk.level, riskReasons: risk.reasons } : {}),
        customerSnapshot: this.buildCustomerSnapshot(customer),
        addressSnapshot: address ? this.buildAddressSnapshot(address) : Prisma.JsonNull,
        // 25/09/2026: motivo do frete gratis vai no snapshot pro PDV mostrar
        // "PRIMEIRO PEDIDO" como o app antigo fazia (ver buildPedidoObs).
        // Entrega com frete zero que nao foi merecido pela zona/valor minimo
        // so passa pelo antifraude acima se for o primeiro pedido.
        deliverySnapshot: this.buildDeliverySnapshot(
          quotedDeliveryAmount,
          address,
          {
            ...(deliverySnapshot || {}),
            freeShippingReason:
              fulfillmentType === 'DELIVERY' && !quotedDeliveryAmount
                ? (freeShippingEarned ? 'EARNED' : 'FIRST_ORDER')
                : null,
          },
          fulfillmentType,
          deliveryAreaId,
        ),
        priceSnapshot: this.buildPriceSnapshot({ subtotal, deliveryAmount: quotedDeliveryAmount, discountAmount, total, couponCode, quote }),
        items: {
          create: itemsWithPrices.map((item) => ({
            ...item,
            tenantId,
            storeId,
            requestedQuantity: this.decimal3(item.quantity),
            fulfilledQuantity: this.decimal3(item.quantity),
            finalUnitPrice: this.decimal2(item.unitPrice),
            finalSubtotal: this.decimal2(item.subtotal),
            status: 'PENDING',
            substitutionPolicy: substitutionByProductId.get(item.productId) || 'ALLOW',
          })),
        },
      },
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
    }).catch(async (error) => {
      await this.inventoryService.releaseOrderReservations(orderId, 'Falha ao criar pedido apos reserva')
      await this.markCreateOrderIdempotencyFailed(idempotency.recordId)
      throw error
    })

    await this.recordOrderEvent(order, 'order.created', {
      status: order.status,
      paymentStatus: order.paymentStatus,
      channel,
      fulfillmentType,
      subtotal,
      delivery: quotedDeliveryAmount,
      discount: discountAmount,
      total,
      itemCount: order.items.length,
      deliveryAreaId: order.deliveryAreaId,
    })

    await this.prisma.idempotencyKey.update({
      where: { id: idempotency.recordId },
      data: { status: 'COMPLETED', responseRef: order.id },
    })

    // Pedido ja foi commitado e a idempotencyKey ja foi marcada COMPLETED
    // acima -- se essa gravacao falhar (conexao caiu, limite de cupom
    // estourado por concorrencia), nao pode derrubar a resposta pro cliente
    // fingindo que o pedido nao foi criado quando ele ja foi. So loga.
    try {
      await this.pricingService.recordPromotionUsage(quote, order.id, customerId)
    } catch (err) {
      this.logger.error(`Falha ao registrar uso de promocao do pedido ${order.id}: ${err instanceof Error ? err.message : err}`)
    }

    this.fraud?.recordSignals(tenantId, customerId, fraudCtx, customer.email).catch(() => null)
    // Comprou: o carrinho guardado acabou (o lembrete de carrinho nao sai mais).
    try {
      await this.prisma.cartSnapshot.deleteMany({ where: { customerId } })
    } catch {
      // Lembrete e acessorio: falhar aqui nao pode derrubar o pedido ja gravado.
    }

    // Avisa o celular de quem separa quando o pedido CHEGA (24/12/2026). Antes
    // saia na criacao da tarefa, ou seja, quando alguem ja tinha aberto o pedido.
    // Com a loja fechada, quem avisa e o `sendDuePickingAlerts`, na abertura.
    if (order.status === 'CONFIRMED') void this.notifyTeamOfArrival(order)

    await this.orderOrchestrationService.syncCreatedOrder(
      this.toOrderOrchestrationPayload(order, orchestrationItems, address),
    )

    const whatsapp = await this.sendWhatsAppMessage(order, changeAmount)

    return {
      order,
      whatsapp,
    }
  }

  async update(id: string, updateOrderDto: UpdateOrderDto) {
    const { items, ...updateData } = updateOrderDto
    const order = await this.prisma.order.update({
      where: { id },
      data: updateData,
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
    })

    await this.recordOrderEvent(order, 'order.updated', {
      changedFields: Object.keys(updateData),
    })

    return order
  }

  /**
   * Ultimo passo pelo app de separacao (03/10/2026): enquanto o entregador nao
   * usa o app dele (o motoboy ainda nao tem celular da loja), quem separa marca
   * a entrega ou conclui a retirada. So estes dois passos, os mesmos do botao
   * principal do admin, e pela mesma regra (aviso ao cliente, quem mudou).
   */
  async finishFromPicking(id: string, actor?: OrderOmsActor) {
    const order = await this.prisma.order.findUnique({ where: { id }, select: { status: true } })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')
    const next = finishStatusAfter(order.status)
    if (!next) {
      throw new BadRequestException(
        ['COMPLETED', 'PARTIALLY_CANCELLED', 'CANCELLED', 'REFUNDED'].includes(order.status)
          ? 'Este pedido já foi encerrado.'
          : 'Este pedido ainda não pode ser finalizado: ele precisa passar pelo caixa primeiro.',
      )
    }
    return this.updateStatus(id, next, undefined, actor)
  }

  async updateStatus(id: string, status: string, reason?: string, actor?: OrderOmsActor) {
    const previousOrder = await this.prisma.order.findUnique({
      where: { id },
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
    })
    if (!previousOrder) {
      throw new NotFoundException('Pedido nao encontrado.')
    }
    if (!ORDER_STATUSES.has(status)) {
      throw new BadRequestException(`Status desconhecido: ${status}.`)
    }
    // 29/09/2026: pedido cancelado ja foi cancelado no ERP e liberou estoque e
    // vaga -- "reabrir" pelo seletor do admin deixava o pedido vivo aqui e
    // morto la. So segue para estorno.
    if (['CANCELLED', 'REFUNDED'].includes(previousOrder.status) && status !== previousOrder.status && !(previousOrder.status === 'CANCELLED' && status === 'REFUNDED')) {
      throw new BadRequestException('Pedido cancelado não pode voltar ao fluxo. Se foi engano, faça um novo pedido.')
    }

    if (status === 'CONFIRMED') {
      if (this.requiresOnlinePaymentAuthorization(previousOrder)) {
        throw new BadRequestException('Pedido online so pode ser confirmado apos pagamento autorizado ou capturado.')
      }

      const activeReservations = await this.prisma.stockReservation.count({
        where: { orderId: id, status: 'ACTIVE' },
      })
      if (activeReservations === 0) {
        throw new BadRequestException('Pedido nao possui reserva de estoque ativa para confirmacao.')
      }
    }

    const order = await this.prisma.order.update({
      where: { id },
      data: { 
        status,
        ...(reason && { cancellationReason: reason })
      },
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
    })

    if (status === 'CANCELLED') {
      // Pedido cancelado sai da fila de separacao (antes a tarefa ficava aberta).
      await this.prisma.pickingTask.updateMany({
        where: { orderId: order.id, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        data: { status: 'CANCELLED' },
      })
      await this.inventoryService.releaseOrderReservations(order.id, reason || 'Pedido cancelado')
      // Pedido cancelado devolve o cupom (29/09/2026): o uso seguia contando no
      // limite e o cliente nao conseguia usar o BEMVINDO de novo.
      await this.prisma.promotionUsage.deleteMany({ where: { orderId: order.id } })
      await this.orderOrchestrationService.syncCancelledOrder(
        this.toOrderOrchestrationPayload(
          order,
          order.items.map((item) => ({
            productId: item.productId,
            productName: item.product?.name || null,
            ean: item.product?.ean || null,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            subtotal: item.subtotal,
            scannedCode: null,
          })),
        ),
        reason,
      )
    }

    this.notificationsService.notifyOrderStatusChange(order.id, status).catch(() => {})

    if (status === 'CONFIRMED') {
      await this.inventoryService.consumeOrderReservations(order.id)
      this.integrationsService.syncFiscalDocument(order.id).catch((err: Error) => {
        this.logger.warn(`Falha ao emitir NF-e para pedido ${order.id}: ${err.message}`)
      })
      if (process.env.ENABLE_PAYMENTS_INTEGRATION === 'true') {
        this.integrationsService.syncChargePayment(order.id).catch((err: Error) => {
          this.logger.warn(`Falha ao gerar cobrança para pedido ${order.id}: ${err.message}`)
        })
      }
    }

    await this.auditLogService.log({
      action: 'UPDATE_STATUS',
      entity: 'ORDER',
      entityId: order.id,
      changes: { status },
    })

    await this.recordOrderEvent(order, this.orderEventTypeForStatus(status), {
      previousStatus: previousOrder.status,
      status,
      reason: reason || null,
    }, actor)

    return order
  }

  async remove(id: string) {
    return this.prisma.order.delete({
      where: { id },
    })
  }

  async findAdminOrders(context: Partial<OrderTenantContext>, filters: AdminOrderFilters = {}) {
    const summary = filters.view === 'summary'
    const limit = Math.min(Math.max(Number(filters.limit || 50), 1), summary ? 1000 : 200)
    const where: Prisma.OrderWhereInput = {
      ...tenantStoreWhere(context),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.paymentStatus ? { paymentStatus: filters.paymentStatus } : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.productId ? { items: { some: { productId: filters.productId } } } : {}),
    }

    if (summary) {
      const orders = await this.prisma.order.findMany({
        where,
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          scheduledFor: true,
          erpDav: true,
          total: true,
          delivery: true,
          paymentMethod: true,
          paymentStatus: true,
          notes: true,
          fulfillmentType: true,
          addressSnapshot: true,
          customer: { select: { id: true, name: true, whatsapp: true } },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
      })
      return this.withTimesAndReceipt(orders)
    }

    return this.prisma.order.findMany({
      where,
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
  }

  async findAdminOrder(id: string, context: Partial<OrderTenantContext>) {
    const order = await this.findOrderForOms(id, context)
    const events = await this.prisma.orderEvent.findMany({
      where: { orderId: id, ...tenantStoreWhere(context) },
      orderBy: { createdAt: 'asc' },
    })

    const byStaff = [...new Set(events.filter((e) => e.actorType !== 'CUSTOMER' && e.actorId).map((e) => e.actorId as string))]
    const [staff, customerOrders, task] = await Promise.all([
      byStaff.length ? this.prisma.admin.findMany({ where: { id: { in: byStaff } }, select: { id: true, name: true } }) : [],
      // Quantos pedidos validos o cliente ja tinha feito ate este (contando ele).
      this.prisma.order.count({
        where: { ...tenantStoreWhere(context), customerId: order.customerId, createdAt: { lte: order.createdAt }, status: { notIn: ['CANCELLED', 'REFUNDED'] } },
      }),
      this.prisma.pickingTask.findFirst({ where: { orderId: id, ...tenantStoreWhere(context) }, select: { id: true, pickerName: true } }),
    ])
    const names = new Map<string, string | null>(staff.map((s): [string, string | null] => [s.id, s.name]))
    const pickers = pickerNames(events)
    const receipt = receiptCheck(order.items, events, Number(order.discount || 0))
    const withNames = events.map((e) => ({ ...e, actorName: pickers.get(e.id) || (e.actorId && names.get(e.actorId)) || null }))
    const review = withNames.filter((e) => e.type === RECEIPT_REVIEWED).at(-1)
    return {
      ...order,
      events: withNames,
      times: orderMilestones(events),
      receipt,
      earlyReceipt: earlyReceipt(order.status, events),
      receiptReview: review && receiptReviewHolds(review.payload, receipt?.totalFaturado, order.total) ? { at: review.createdAt, by: review.actorName } : null,
      pickerName: task?.pickerName ?? null,
      pickingTaskId: task?.id ?? null,
      customerOrderNumber: customerOrders,
    }
  }

  /** Quando cada etapa aconteceu e o valor do cupom, para a lista de pedidos do admin. */
  private async withTimesAndReceipt<T extends { id: string; total: number; status: string }>(orders: T[]) {
    if (orders.length === 0) return []
    const ids = orders.map((o) => o.id)
    const [events, receipts, reviews, tasks, early] = await Promise.all([
      this.prisma.orderEvent.findMany({
        where: { orderId: { in: ids }, type: { in: Object.keys(MILESTONE_EVENTS) } },
        orderBy: { createdAt: 'asc' },
        select: { orderId: true, type: true, createdAt: true },
      }),
      // So o numero: o evento guarda o cupom inteiro e a lista recarrega a cada minuto.
      this.prisma.$queryRaw<Array<{ orderId: string; value: number | null }>>`
        SELECT DISTINCT ON ("orderId") "orderId", (payload->'pagamento'->>'valorCupom')::float AS value
        FROM order_events
        WHERE "orderId" IN (${Prisma.join(ids)}) AND type IN ('order.invoice_reconciled', 'order.invoice_diverged')
        ORDER BY "orderId", "createdAt" DESC`,
      this.prisma.orderEvent.findMany({
        where: { orderId: { in: ids }, type: RECEIPT_REVIEWED },
        orderBy: { createdAt: 'asc' },
        select: { orderId: true, payload: true },
      }),
      this.prisma.pickingTask.findMany({ where: { orderId: { in: ids }, pickerName: { not: null } }, select: { orderId: true, pickerName: true } }),
      this.prisma.orderEvent.findMany({ where: { orderId: { in: ids }, type: INVOICED_EARLY }, select: { orderId: true, type: true, createdAt: true, payload: true } }),
    ])
    const byOrder = new Map<string, typeof events>()
    for (const e of events) byOrder.set(e.orderId, [...(byOrder.get(e.orderId) || []), e])
    const receiptByOrder = new Map(receipts.map((r) => [r.orderId, r.value]))
    const reviewByOrder = new Map(reviews.map((r) => [r.orderId, r.payload]))
    const pickerByOrder = new Map(tasks.map((t) => [t.orderId, t.pickerName]))
    return orders.map((o) => {
      const receiptTotal = receiptByOrder.get(o.id) ?? null
      return {
        ...o,
        times: orderMilestones(byOrder.get(o.id) || []),
        receiptTotal,
        earlyReceipt: earlyReceipt(o.status, early.filter((e) => e.orderId === o.id)),
        receiptReviewed: receiptReviewHolds(reviewByOrder.get(o.id), receiptTotal, o.total),
        pickerName: pickerByOrder.get(o.id) ?? null,
      }
    })
  }

  /**
   * "Conferido" na diferenca do cupom (30/12/2026): guarda os valores que a
   * pessoa viu, calculados aqui. `reviewed: false` desfaz.
   */
  pdvReceipt(id: string, context: Partial<OrderTenantContext>) {
    return this.orderOrchestrationService.pdvReceipt(context, id)
  }

  /** "Vincular ao cupom": pedido faturado no PDV que ainda constava em separacao. */
  async linkReceipt(id: string, context: Partial<OrderTenantContext>, actor?: OrderOmsActor) {
    await this.orderOrchestrationService.linkReceipt(context, id, actor)
    return this.findAdminOrder(id, context)
  }

  async reviewReceipt(id: string, reviewed: boolean, context: Partial<OrderTenantContext>, actor?: OrderOmsActor) {
    const order = await this.findAdminOrder(id, context)
    if (!order.receipt) throw new BadRequestException('Este pedido ainda não tem cupom conferido.')
    await this.recordOrderEvent(order, RECEIPT_REVIEWED, reviewed
      ? { receiptTotal: order.receipt.totalFaturado, orderTotal: order.total, diferenca: order.receipt.diferenca }
      : { receiptTotal: null, orderTotal: null }, actor)
    return this.findAdminOrder(id, context)
  }

  async addOrderEvent(
    id: string,
    dto: { type: string; payload?: Record<string, unknown>; status?: string; paymentStatus?: string },
    context: Partial<OrderTenantContext>,
    actor?: OrderOmsActor,
  ) {
    const current = await this.findOrderForOms(id, context)
    const data: Prisma.OrderUpdateInput = {}
    if (dto.status && dto.status !== current.status) {
      // Mesma trava do updateStatus: evento nao pode ser atalho para status invalido ou reabrir cancelado.
      if (!ORDER_STATUSES.has(dto.status)) throw new BadRequestException(`Status desconhecido: ${dto.status}.`)
      if (['CANCELLED', 'REFUNDED'].includes(current.status) && !(current.status === 'CANCELLED' && dto.status === 'REFUNDED')) {
        throw new BadRequestException('Pedido cancelado não pode voltar ao fluxo. Se foi engano, faça um novo pedido.')
      }
    }
    if (dto.status && dto.status !== current.status) data.status = dto.status
    if (dto.paymentStatus && dto.paymentStatus !== current.paymentStatus) data.paymentStatus = dto.paymentStatus

    const order = Object.keys(data).length > 0
      ? await this.prisma.order.update({
          where: { id },
          data,
          include: {
            customer: { select: CUSTOMER_SAFE_SELECT },
            items: { include: { product: true } },
          },
        })
      : current

    const event = await this.recordOrderEvent(order, dto.type, {
      ...(dto.payload || {}),
      previousStatus: current.status,
      status: order.status,
      previousPaymentStatus: current.paymentStatus,
      paymentStatus: order.paymentStatus,
    }, actor)

    return { order, event }
  }

  async cancelOrder(id: string, reason: string | undefined, context: Partial<OrderTenantContext>, actor?: OrderOmsActor) {
    await this.findOrderForOms(id, context)
    return this.updateStatus(id, 'CANCELLED', reason, actor)
  }

  async cancelOrderItem(
    orderId: string,
    itemId: string,
    dto: { reason?: string; pickerNotes?: string },
    context: Partial<OrderTenantContext>,
    actor?: OrderOmsActor,
  ) {
    const order = await this.findOrderForOms(orderId, context)
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId, tenantId: order.tenantId, storeId: order.storeId },
      include: { product: true },
    })
    if (!item) throw new NotFoundException('Item do pedido nao encontrado.')

    const updatedItem = await this.prisma.orderItem.update({
      where: { id: itemId },
      data: {
        status: 'CANCELLED',
        fulfilledQuantity: this.decimal3(0),
        finalUnitPrice: this.decimal2(this.numberValue(item.finalUnitPrice) ?? item.unitPrice),
        finalSubtotal: this.decimal2(0),
        cutReason: dto.reason || null,
        pickerNotes: dto.pickerNotes || null,
      },
      include: { product: true },
    })

    const recalculated = await this.recalculateOrderTotals(orderId)
    await this.recordOrderEvent(recalculated, 'order.item_cancelled', {
      itemId,
      productId: item.productId,
      productName: item.product?.name || null,
      previousStatus: item.status,
      status: updatedItem.status,
      reason: dto.reason || null,
      pickerNotes: dto.pickerNotes || null,
      total: recalculated.total,
    }, actor)

    return { order: recalculated, item: updatedItem }
  }

  async substituteOrderItem(
    orderId: string,
    itemId: string,
    dto: { substituteProductId: string; quantity?: number; reason?: string; pickerNotes?: string },
    context: Partial<OrderTenantContext>,
    actor?: OrderOmsActor,
  ) {
    const order = await this.findOrderForOms(orderId, context)
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId, tenantId: order.tenantId, storeId: order.storeId },
      include: { product: true },
    })
    if (!item) throw new NotFoundException('Item do pedido nao encontrado.')

    const substitute = await this.prisma.product.findFirst({
      where: {
        id: dto.substituteProductId,
        tenantId: order.tenantId,
        storeId: order.storeId,
        active: true,
      },
    })
    if (!substitute) throw new NotFoundException('Produto substituto nao encontrado.')

    const quantity = dto.quantity ?? this.numberValue(item.fulfilledQuantity) ?? item.quantity
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException('Quantidade de substituicao invalida.')
    }

    const unitPrice = substitute.promotionalPrice ?? substitute.price
    const subtotal = this.roundMoney(unitPrice * quantity)
    const substituteItem = await this.prisma.orderItem.create({
      data: {
        tenantId: order.tenantId,
        storeId: order.storeId,
        orderId,
        productId: substitute.id,
        quantity,
        unitPrice,
        subtotal,
        requestedQuantity: this.decimal3(quantity),
        fulfilledQuantity: this.decimal3(quantity),
        finalUnitPrice: this.decimal2(unitPrice),
        finalSubtotal: this.decimal2(subtotal),
        status: 'PICKED',
        substitutionPolicy: item.substitutionPolicy || 'ALLOW',
        pickerNotes: dto.pickerNotes || null,
      },
      include: { product: true },
    })

    const updatedItem = await this.prisma.orderItem.update({
      where: { id: itemId },
      data: {
        status: 'SUBSTITUTED',
        fulfilledQuantity: this.decimal3(0),
        finalSubtotal: this.decimal2(0),
        substitutedByItemId: substituteItem.id,
        cutReason: dto.reason || null,
        pickerNotes: dto.pickerNotes || null,
      },
      include: { product: true },
    })

    const recalculated = await this.recalculateOrderTotals(orderId)
    await this.recordOrderEvent(recalculated, 'order.substitution_accepted', {
      sourceItemId: item.id,
      sourceProductId: item.productId,
      sourceProductName: item.product?.name || null,
      substituteItemId: substituteItem.id,
      substituteProductId: substitute.id,
      substituteProductName: substitute.name,
      quantity,
      unitPrice,
      subtotal,
      reason: dto.reason || null,
      pickerNotes: dto.pickerNotes || null,
      total: recalculated.total,
    }, actor)

    return { order: recalculated, sourceItem: updatedItem, substituteItem }
  }

  async recalculateOrder(id: string, context: Partial<OrderTenantContext>, actor?: OrderOmsActor) {
    await this.findOrderForOms(id, context)
    const order = await this.recalculateOrderTotals(id)
    await this.recordOrderEvent(order, 'order.recalculated', {
      subtotal: order.subtotal,
      delivery: order.delivery,
      discount: order.discount,
      total: order.total,
    }, actor)
    return order
  }

  private async findOrderForOms(id: string, context?: Partial<OrderTenantContext>): Promise<OrderWithRelations> {
    const scopedWhere = tenantStoreWhere(context)
    const include = {
      customer: { select: CUSTOMER_SAFE_SELECT },
      items: { include: { product: true } },
    }

    const order = Object.keys(scopedWhere).length > 0
      ? await this.prisma.order.findFirst({
          where: { id, ...scopedWhere },
          include,
        })
      : await this.prisma.order.findUnique({
          where: { id },
          include,
        })

    if (!order) throw new NotFoundException('Pedido nao encontrado.')
    return order
  }

  private async recalculateOrderTotals(orderId: string): Promise<OrderWithRelations> {
    const order = await this.findOrderForOms(orderId)
    const activeItems = await this.prisma.orderItem.findMany({
      where: { orderId },
      include: { product: true },
    })

    const subtotal = activeItems.reduce((sum, item) => {
      if (['CANCELLED', 'SUBSTITUTED'].includes(item.status)) return sum
      const finalSubtotal = this.numberValue(item.finalSubtotal)
      return sum + (finalSubtotal ?? item.subtotal)
    }, 0)
    const roundedSubtotal = this.roundMoney(subtotal)
    const total = this.roundMoney(orderTotal(roundedSubtotal, order.delivery, order.discount))

    return this.prisma.order.update({
      where: { id: orderId },
      data: {
        subtotal: roundedSubtotal,
        total,
      },
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: { include: { product: true } },
      },
    })
  }

  private async recordOrderEvent(
    order: Pick<OrderWithRelations, 'id' | 'tenantId' | 'storeId' | 'status' | 'paymentStatus'>,
    type: string,
    payload: Record<string, unknown>,
    actor?: OrderOmsActor,
  ) {
    const event = await this.prisma.orderEvent.create({
      data: {
        tenantId: order.tenantId || DEFAULT_TENANT_ID,
        storeId: order.storeId || DEFAULT_STORE_ID,
        orderId: order.id,
        type,
        payload: this.toJsonPayload(payload),
        actorType: actor?.actorType || 'SYSTEM',
        actorId: actor?.actorId || null,
      },
    })

    const webhookType = type === 'order.created'
      ? 'order.created'
      : payload.previousStatus || payload.status
        ? 'order.status_changed'
        : null
    if (webhookType) {
      this.publicApiService.emitWebhookEvent(webhookType, {
        orderId: order.id,
        eventType: type,
        status: order.status,
        paymentStatus: order.paymentStatus,
        payload,
      }, order.tenantId || DEFAULT_TENANT_ID, order.storeId || DEFAULT_STORE_ID).catch(() => null)
    }

    return event
  }

  private toJsonPayload(payload: Record<string, unknown>): Prisma.InputJsonObject {
    return JSON.parse(JSON.stringify(payload || {})) as Prisma.InputJsonObject
  }

  private orderEventTypeForStatus(status: string) {
    const eventByStatus: Record<string, string> = {
      CREATED: 'order.created',
      PAYMENT_PENDING: 'order.payment_pending',
      CONFIRMED: 'order.confirmed',
      PICKING_PENDING: 'order.picking_pending',
      PICKING: 'order.picking_started',
      WAITING_CUSTOMER_SUBSTITUTION: 'order.waiting_customer_substitution',
      CONFERENCE_PENDING: 'order.conference_pending',
      PACKING: 'order.packed',
      READY_FOR_PICKUP: 'order.ready_for_pickup',
      READY_FOR_DELIVERY: 'order.ready_for_delivery',
      OUT_FOR_DELIVERY: 'order.out_for_delivery',
      DELIVERED: 'order.delivered',
      COMPLETED: 'order.completed',
      PARTIALLY_CANCELLED: 'order.partially_cancelled',
      CANCELLED: 'order.cancelled',
      REFUNDED: 'order.refunded',
      FAILED_SYNC: 'order.failed_sync',
    }

    return eventByStatus[status] || 'order.status_updated'
  }

  private normalizeCode(value: string | undefined, fallback: string) {
    const normalized = String(value || fallback).trim().toUpperCase()
    return normalized || fallback
  }

  private requiresOnlinePaymentAuthorization(order: Pick<OrderWithRelations, 'paymentMethod' | 'paymentStatus'>) {
    const gatewayActive = ['ENABLE_PAYMENTS_INTEGRATION', 'INTEGRATION_PAYMENTS_ENABLED'].some((key) => {
      const value = String(process.env[key] || '').trim().toLowerCase()
      return value === 'true' || value === '1' || value === 'yes' || value === 'on'
    })
    if (!gatewayActive) return false

    const offlineMethods = new Set(['CASH', 'DINHEIRO', 'MONEY', 'CARD', 'CARD_ON_DELIVERY', 'CARTAO', 'CARTAO_ENTREGA'])
    const method = this.normalizeCode(order.paymentMethod, 'CASH')
    if (offlineMethods.has(method)) return false

    const paidStatuses = new Set(['PAID', 'AUTHORIZED', 'CAPTURED'])
    return !paidStatuses.has(this.normalizeCode(order.paymentStatus, 'UNPAID'))
  }

  private decimal3(value: number) {
    return new Prisma.Decimal(Number(value || 0).toFixed(3))
  }

  private decimal2(value: number) {
    return new Prisma.Decimal(this.roundMoney(value).toFixed(2))
  }

  private roundMoney(value: number) {
    return Number(Number(value || 0).toFixed(2))
  }

  private numberValue(value: Prisma.Decimal | number | string | null | undefined) {
    if (value === null || value === undefined) return undefined
    const numberValue = Number(value)
    return Number.isFinite(numberValue) ? numberValue : undefined
  }

  private async beginCreateOrderIdempotency(createOrderDto: CreateOrderDto): Promise<{ recordId: string; order?: OrderWithRelations }> {
    const key = String(createOrderDto.idempotencyKey || '').trim()
    if (!key) {
      throw new BadRequestException('idempotencyKey e obrigatorio para criar pedido.')
    }

    const tenantId = createOrderDto.tenantId || DEFAULT_TENANT_ID
    const storeId = createOrderDto.storeId || DEFAULT_STORE_ID
    const scope = `orders:create:${tenantId}:${storeId}:${createOrderDto.customerId}`
    const requestHash = this.hashCreateOrderRequest(createOrderDto)

    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { tenantId_storeId_scope_key: { tenantId, storeId, scope, key } },
    })

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new BadRequestException('idempotencyKey ja foi usada com outro payload.')
      }

      if (existing.status === 'COMPLETED' && existing.responseRef) {
        const order = await this.findOne(existing.responseRef, { tenantId, storeId })
        if (order) return { recordId: existing.id, order }
      }

      if (existing.status === 'PROCESSING') {
        throw new BadRequestException('Pedido ja esta em processamento para esta idempotencyKey.')
      }

      const updated = await this.prisma.idempotencyKey.update({
        where: { id: existing.id },
        data: {
          status: 'PROCESSING',
          responseRef: null,
          expiresAt: this.idempotencyExpiresAt(),
        },
      })
      return { recordId: updated.id }
    }

    try {
      const created = await this.prisma.idempotencyKey.create({
        data: {
          tenantId,
          storeId,
          scope,
          key,
          requestHash,
          status: 'PROCESSING',
          expiresAt: this.idempotencyExpiresAt(),
        },
      })
      return { recordId: created.id }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.beginCreateOrderIdempotency(createOrderDto)
      }
      throw error
    }
  }

  private async markCreateOrderIdempotencyFailed(recordId: string) {
    await this.prisma.idempotencyKey.update({
      where: { id: recordId },
      data: { status: 'FAILED' },
    }).catch(() => null)
  }

  private hashCreateOrderRequest(createOrderDto: CreateOrderDto) {
    const normalized = {
      customerId: createOrderDto.customerId,
      items: Array.isArray(createOrderDto.items)
        ? createOrderDto.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            scannedCode: item.scannedCode ?? null,
          }))
        : [],
      delivery: createOrderDto.delivery ?? null,
      discount: createOrderDto.discount ?? null,
      paymentMethod: createOrderDto.paymentMethod ?? null,
      notes: createOrderDto.notes ?? null,
      changeAmount: createOrderDto.changeAmount ?? null,
      deviceId: createOrderDto.deviceId ?? null,
      couponCode: createOrderDto.couponCode ?? null,
      deliveryAddressId: createOrderDto.deliveryAddressId ?? null,
      tenantId: createOrderDto.tenantId || DEFAULT_TENANT_ID,
      storeId: createOrderDto.storeId || DEFAULT_STORE_ID,
      channel: this.normalizeCode(createOrderDto.channel, 'STOREFRONT'),
      fulfillmentType: this.normalizeCode(createOrderDto.fulfillmentType, 'DELIVERY'),
      deliveryAreaId: createOrderDto.deliveryAreaId ?? null,
    }

    return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
  }

  private idempotencyExpiresAt() {
    return new Date(Date.now() + 24 * 60 * 60 * 1000)
  }

  private buildCustomerSnapshot(customer: {
    id: string
    name: string
    cpf?: string | null
    whatsapp: string
    email?: string | null
  }) {
    return {
      id: customer.id,
      name: customer.name,
      cpf: customer.cpf ?? null,
      whatsapp: customer.whatsapp,
      email: customer.email ?? null,
    }
  }

  private buildAddressSnapshot(address: {
    id: string
    street: string
    number: string
    complement?: string | null
    neighborhood: string
    city: string
    state: string
    zipCode: string
    locality?: string | null
  }) {
    return {
      id: address.id,
      street: address.street,
      number: address.number,
      complement: address.complement ?? null,
      neighborhood: address.neighborhood,
      city: address.city,
      state: address.state,
      zipCode: address.zipCode,
      locality: address.locality ?? null,
    }
  }

  private buildDeliverySnapshot(
    deliveryAmount: number,
    address?: { id: string; zipCode: string } | null,
    snapshot?: Record<string, unknown> | null,
    fulfillmentType = 'DELIVERY',
    deliveryAreaId?: string | null,
  ) {
    return {
      ...(snapshot || {}),
      fee: deliveryAmount,
      mode: fulfillmentType,
      outOfArea: Boolean(snapshot?.outOfArea ?? false),
      addressId: address?.id ?? null,
      zipCode: address?.zipCode ?? null,
      deliveryAreaId: deliveryAreaId || null,
    }
  }

  private buildPriceSnapshot({
    subtotal,
    deliveryAmount,
    discountAmount,
    total,
    couponCode,
    quote,
  }: {
    subtotal: number
    deliveryAmount: number
    discountAmount: number
    total: number
    couponCode?: string
    quote?: {
      channel?: string
      originalDeliveryAmount?: number
      appliedPromotions?: unknown[]
      estimatedMargin?: number | null
      items?: Array<{ productId: string; unitPrice: number; priceListId: string | null; margin: number | null }>
    }
  }): Prisma.InputJsonObject {
    const promotions = JSON.parse(JSON.stringify(quote?.appliedPromotions || [])) as Prisma.InputJsonValue
    const quoteItems = JSON.parse(JSON.stringify(quote?.items?.map((item) => ({
      productId: item.productId,
      unitPrice: item.unitPrice,
      priceListId: item.priceListId,
      margin: item.margin,
    })) || [])) as Prisma.InputJsonValue

    return {
      subtotal,
      delivery: deliveryAmount,
      originalDelivery: quote?.originalDeliveryAmount ?? deliveryAmount,
      discount: discountAmount,
      total,
      couponCode: couponCode ? couponCode.toUpperCase() : null,
      channel: quote?.channel || 'STOREFRONT',
      appliedPromotions: promotions,
      estimatedMargin: quote?.estimatedMargin ?? null,
      items: quoteItems,
    }
  }

  /**
   * O frete zero e legitimo quando a propria zona nao cobra taxa ou quando o
   * pedido bateu o valor minimo de frete gratis dela.
   *
   * Consulta a zona no banco em vez de confiar no que veio na requisicao:
   * o antifraude existe justamente porque da pra chamar POST /orders direto
   * com delivery=0, entao o snapshot enviado pelo cliente nao vale como prova.
   */
  private async isFreeShippingEarnedByZone(
    context: OrderTenantContext,
    deliveryAreaId: string | undefined,
    subtotal: number,
  ): Promise<boolean> {
    // As zonas reais (com fee/freeAbove) moram em DeliveryZone -- DeliveryArea
    // e outro model, hoje sem nenhuma linha em producao. Usar o model errado
    // aqui fazia essa checagem nunca reconhecer frete gratis legitimo.
    const zone = deliveryAreaId
      ? await this.prisma.deliveryZone.findFirst({
          where: { id: deliveryAreaId, ...tenantStoreWhere(context) },
          select: { fee: true, freeAbove: true },
        })
      : null

    if (zone) {
      if (Number(zone.fee) === 0) return true
      if (zone.freeAbove != null) return subtotal >= Number(zone.freeAbove)
    }

    // Localidade da tabela de frete (deliveryAreaId `balcao:<code>`, 30/09/2026).
    if (deliveryAreaId?.startsWith('balcao:')) {
      const pointRow = await this.prisma.deliveryPoint.findFirst({
        where: { code: deliveryAreaId.slice('balcao:'.length), ...tenantStoreWhere(context) },
        select: { fee: true, freeAbove: true },
      })
      if (pointRow && Number(pointRow.fee) === 0) return true
      if (pointRow?.freeAbove != null) return subtotal >= Number(pointRow.freeAbove)
    }

    // Zona sem freeAbove proprio (ou pedido sem zona, ex.: retirada) cai no
    // valor minimo global configurado em Admin > Marca.
    const brand = await this.brandService.get()
    return brand.freeShippingThreshold != null && subtotal >= Number(brand.freeShippingThreshold)
  }

  private async sendWhatsAppMessage(order: OrderWithRelations, changeAmount?: string): Promise<WhatsAppDispatchResult | null> {
    const brand = await this.brandService.get()
    const storeWhatsapp = brand.contactWhatsapp || process.env.VITE_CONTACT_WHATSAPP
    if (!storeWhatsapp) {
      this.logger.warn('Nenhum WhatsApp da loja configurado (Admin > Marca) - confirmacao nao enviada')
      return null
    }

    // O DAV nasce no syncCreatedOrder (chamado antes daqui) -- o objeto `order`
    // em memoria e anterior a ele, entao le do banco. E o numero que a loja
    // digita no PDV para puxar o pedido.
    const { erpDav } = (await this.prisma.order.findUnique({ where: { id: order.id }, select: { erpDav: true } })) ?? { erpDav: null }
    return this.whatsappService.sendOrderConfirmation(storeWhatsapp, {
      id: order.id.slice(-8).toUpperCase(),
      dav: erpDav,
      total: order.total,
      // Contagem de produtos: somar quantity misturava kg de pesavel com unidades ("Itens: 2.42").
      items: order.items.length,
      customerName: order.customer.name,
      paymentMethod: order.paymentMethod,
      notes: order.notes,
      changeAmount: changeAmount,
    })
  }

  private toOrderOrchestrationPayload(
    order: OrderWithRelations,
    sourceItems: Array<{
      productId: string
      productName: string | null
      ean: string | null
      quantity: number
      unitPrice: number
      subtotal: number
      scannedCode?: string | null
    }>,
    deliveryAddress?: { street: string; number: string; complement: string | null; neighborhood: string; city: string; state: string; zipCode: string } | null,
  ): InternalOrderContract {
    const sourceByProduct = new Map(sourceItems.map((item) => [item.productId, item]))

    return {
      orderId: order.id,
      customerId: order.customerId,
      fulfillmentType: order.fulfillmentType,
      deliveryAreaId: order.deliveryAreaId,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      subtotal: order.subtotal,
      delivery: order.delivery,
      discount: order.discount,
      total: order.total,
      notes: order.notes,
      freeShippingReason: (order.deliverySnapshot as { freeShippingReason?: FreeShippingReason } | null)?.freeShippingReason ?? null,
      customer: {
        id: order.customer.id,
        cpf: order.customer.cpf,
        name: order.customer.name,
        whatsapp: order.customer.whatsapp,
        email: order.customer.email,
      },
      deliveryAddress: deliveryAddress ?? null,
      scheduledFor: order.scheduledFor ? order.scheduledFor.toISOString() : null,
      items: order.items.map((item) => {
        const source = sourceByProduct.get(item.productId)
        const { isFractional, fractionStep } = item.product
          ? resolveEffectiveFractional(item.product)
          : { isFractional: false, fractionStep: null }
        const listUnitPrice = item.product
          ? Number(item.product.promotionalPrice ?? item.product.price)
          : item.unitPrice

        return {
          productId: item.productId,
          // JON-17: achado testando o cutover de ponta a ponta em
          // 10/09/2026 -- `sourceItems` (quote.items da PricingService, ou o
          // map manual em cancelamento) nunca carregou erpProductId, so
          // preco. `item.product` ja vem incluido aqui (order.items com
          // product:true), e e a fonte confiavel: sem isso, o mapper da
          // AntenorApi caia no fallback de EAN como cdProduto e a API
          // recusava com 400 (cdProduto tem que ser o codigo interno deles,
          // nao o EAN de 13 digitos).
          erpProductId: item.product?.erpProductId ?? null,
          productName: source?.productName || item.product?.name || null,
          ean: source?.ean || item.product?.ean || null,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          subtotal: item.subtotal,
          scannedCode: source?.scannedCode || null,
          isFractional,
          fractionStep,
          listUnitPrice,
        }
      }),
    }
  }
  async listSubstitutionEvents(context: Partial<OrderTenantContext> | undefined, filters: { from?: string; to?: string; limit?: number } = {}) {
    const scoped = tenantStoreWhere(context)
    const { from, to } = resolveDateRange(filters, 30)

    const events = await this.prisma.orderEvent.findMany({
      where: {
        ...scoped,
        type: 'order.substitution_accepted',
        createdAt: { gte: from, lte: to },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(filters.limit || 200, 500),
    })

    const actorIds = Array.from(new Set(events.map((e) => e.actorId).filter((id): id is string => Boolean(id))))
    const actors = actorIds.length
      ? await this.prisma.admin.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } })
      : []
    const actorById = new Map(actors.map((a) => [a.id, a]))

    return events.map((event) => ({
      id: event.id,
      orderId: event.orderId,
      createdAt: event.createdAt,
      actorType: event.actorType,
      actorId: event.actorId,
      actorName: (event.actorId && actorById.get(event.actorId)?.name) || null,
      payload: event.payload,
    }))
  }
}
