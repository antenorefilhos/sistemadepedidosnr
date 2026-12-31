import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { CUSTOMER_SAFE_SELECT } from '../../common/customer-safe-select'
import { PrismaService } from '../../common/prisma.service'
import { FreeShippingReason, InternalOrderAddressContract, InternalOrderContract } from './dto/order-contract.dto'
import { SolidcomPedidoDto } from './dto/solidcom-order.dto'
import { SolidcomERPService } from './solidcom-erp.service'
import {
  AntenorApiService,
  CreateAntenorApiOrderPayload,
  OrderAlreadyInvoicedError,
  OrderNotFoundInErpError,
} from './antenor-api.service'
import { IntegrationModulesService } from './integration-modules.service'
import { requireEnv } from '../../common/require-env'
import { itemSeparado, reconcileInvoicedItems, Reconciliacao } from '../../common/order-reconciliation'
import { BEFORE_CASHIER, INVOICED_EARLY } from '../../common/cashier-status'
import { NotificationsService } from '../notifications/notifications.service'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'

interface ScaleBarcodeParsingResult {
  productCode: number
  totalValue: number
}

/** Tempo para o caixa terminar de registrar o cupom antes de gravar divergencia (ver reconcileInvoicedOrder). */
const CUPOM_ESTAVEL_MS = 20 * 60 * 1000

@Injectable()
export class OrderOrchestrationService {
  private readonly logger = new Logger(OrderOrchestrationService.name)
  private readonly defaultCnpj = Number(requireEnv('SOLIDCOM_CNPJ'))
  private readonly defaultCodEcom = Number(requireEnv('SOLIDCOM_CODECOM'))
  // CPF de balcao usado no pedido enviado ao ERP. Tinha o valor hardcoded aqui
  // -- CPF e' dado pessoal, e a regra do projeto proibe commitar (CLAUDE.md).
  // Sem default: faltando a variavel, estoura no boot em vez de mandar pedido
  // com o CPF de outra pessoa.
  private readonly defaultBalcaoCpf = Number(requireEnv('SOLIDCOM_BALCAO_CPF'))

  constructor(
    private readonly solidcomERPService: SolidcomERPService,
    private readonly antenorApi: AntenorApiService,
    private readonly prisma: PrismaService,
    private readonly integrationModules: IntegrationModulesService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async syncCreatedOrder(payload: InternalOrderContract): Promise<void> {
    // Decisao de 17/09/2026: AntenorApi principal, Solidcom fallback
    // automatico quando ligado (antes: "substituta, nao fallback" -- os dois
    // nunca se cobriam, uma falha da AntenorApi so reenfileirava ela mesma).
    // O toggle de ativa/desativa por modulo ja existia
    // (IntegrationModulesService / tela Integracoes do admin); o que faltava
    // era o SEGUNDO conector so entrar em acao quando o primeiro falha de
    // verdade -- nunca os dois tentando mandar o mesmo pedido em paralelo.
    const antenorapiEnabled = await this.integrationModules.isEnabled('antenorapi')
    const solidcomEnabled = await this.integrationModules.isEnabled('solidcom')

    if (!antenorapiEnabled && !solidcomEnabled) {
      await this.logSyncEvent('SYNC_ORDER_SKIPPED_MODULE_DISABLED', payload.orderId, {
        reason: 'Nenhum conector de ERP habilitado (Solidcom ou AntenorApi)',
      })
      return
    }

    if (antenorapiEnabled) {
      const antenorapi = await this.syncCreatedOrderViaAntenorApi(payload)
      if (antenorapi.ok) return

      // Sem fallback: o OrderSyncRetryScheduler reenvia (idempotente) e a tela
      // Integracoes mostra o pedido sem DAV com o motivo. A fila de outbox nao
      // servia: o despacho dela nunca enviou nada (01/10/2026).
      if (!solidcomEnabled) return

      this.logger.warn(
        `AntenorApi falhou pro pedido ${payload.orderId} (${antenorapi.reason}) -- tentando fallback via Solidcom antes de desistir.`,
      )

      const solidcom = await this.syncCreatedOrderViaSolidcom(payload)
      // So enfileira retentativa da AntenorApi se o fallback Solidcom TAMBEM
      // falhou -- se o Solidcom deu certo, o pedido ja tem DAV real; reenviar
      // pra AntenorApi depois criaria um segundo pedido no ERP deles.
      if (!solidcom.ok) {
        await this.logSyncEvent('SYNC_ORDER_FAILED', payload.orderId, {
          reason: `AntenorApi (${antenorapi.reason}) e fallback Solidcom (${solidcom.reason}) falharam`,
        })
      }
      return
    }

    await this.syncCreatedOrderViaSolidcom(payload)
  }

  /** Extraido de syncCreatedOrder pra servir tanto o fluxo normal quanto o fallback pos-falha da AntenorApi. */
  private async syncCreatedOrderViaSolidcom(payload: InternalOrderContract): Promise<{ ok: boolean; reason?: string }> {
    const externalPayload = this.mapToSolidcomPedido(payload)

    await this.logSyncEvent('INTERNAL_ORDER_CONTRACT_SNAPSHOT', payload.orderId, {
      contract: payload,
      externalPreview: externalPayload,
    })

    try {
      const dav = await this.solidcomERPService.syncOrder(payload.orderId, externalPayload)
      await this.persistErpDav(payload.orderId, dav)
      await this.logSyncEvent('SYNC_ORDER_SUCCESS', payload.orderId, {
        externalNumero: externalPayload.numero,
        codEcom: externalPayload.codEcom,
        dav,
      })
      return { ok: true }
    } catch (error) {
      const reason = this.stringifyError(error)
      await this.logSyncEvent('SYNC_ORDER_FAILED', payload.orderId, {
        reason,
        payload: externalPayload,
      })
      this.logger.warn(`Falha ao encaminhar pedido ${payload.orderId} para integracao ERP`, error)
      return { ok: false, reason }
    }
  }

  /**
   * Cria o pedido via AntenorApi (JON-17). Espelha o fluxo do Solidcom
   * (snapshot antes, persiste o DAV) mas usa `createOrder` em vez de
   * `syncOrder` -- a AntenorApi ja e idempotente por `cdEcomPedido` do lado
   * dela, entao um reenvio via outbox nao duplica.
   *
   * Devolve falha sem enfileirar outbox aqui direto -- quem chama decide
   * entre tentar o fallback Solidcom primeiro ou enfileirar.
   */
  private async syncCreatedOrderViaAntenorApi(payload: InternalOrderContract): Promise<{ ok: boolean; reason?: string }> {
    const externalPayload = this.mapToAntenorApiPedido(payload)

    await this.logSyncEvent('INTERNAL_ORDER_CONTRACT_SNAPSHOT', payload.orderId, {
      contract: payload,
      externalPreview: externalPayload,
    })

    try {
      const resultado = await this.antenorApi.createOrder(externalPayload)
      await this.persistErpDav(payload.orderId, resultado.numeroDAV)
      await this.logSyncEvent('SYNC_ORDER_SUCCESS', payload.orderId, {
        externalNumero: externalPayload.cdEcomPedido,
        dav: resultado.numeroDAV,
        cdPedido: resultado.cdPedido,
        idempotente: resultado.idempotente,
      })
      return { ok: true }
    } catch (error) {
      const reason = this.stringifyError(error)
      await this.logSyncEvent('SYNC_ORDER_FAILED', payload.orderId, {
        reason,
        payload: externalPayload,
      })
      this.logger.warn(`Falha ao encaminhar pedido ${payload.orderId} para AntenorApi`, error)
      return { ok: false, reason }
    }
  }

  /**
   * Mapeia pro formato exato de `POST /api/integracao/pedidos`, confirmado
   * com o `[A1-API]` em 10/09/2026 (ver braincoletivo). Reusa o MESMO
   * `toExternalOrderNumber` do Solidcom pro `cdEcomPedido` -- e o
   * identificador que o webhook (JON-23) e o cancelamento ja usam, trocar
   * de numero no meio da migracao quebraria os dois.
   */
  private mapToAntenorApiPedido(payload: InternalOrderContract): CreateAntenorApiOrderPayload {
    const cdEcomPedido = String(this.toExternalOrderNumber(payload.orderId))
    const isPickup = payload.fulfillmentType === 'PICKUP'

    // Mesmo criterio do Solidcom: cliente aceita substituicao a menos que
    // TODOS os itens tenham dito DENY explicitamente.
    const aceitaTroca = payload.items.some((item) => (item.substitutionPolicy || 'ALLOW') !== 'DENY')

    return {
      cdEcomPedido,
      // Sem abater o desconto: o ERP guarda a soma dos itens e o caixa aplica no PDV.
      valorTotal: this.round2(payload.total + Number(payload.discount || 0)),
      valorFrete: this.round2(payload.delivery),
      formaPagamentoTexto: this.paymentMethodLabel(payload.paymentMethod),
      // Aceita string vazia OU null do lado deles -- reusa buildPedidoObs, que
      // ja resolve pra string sempre (nunca null), mesma funcao do Solidcom.
      observacao: this.buildPedidoObs(payload),
      aceitaTroca,
      // v1.9.0 (AEF-031/JON-106): confirmado com o A1-API em 12/09/2026.
      // buildHoraCombinada e o mesmo metodo que ja alimentava o Solidcom --
      // sem isso, "Hora Combinada" ficava sempre vazia no PDV desde o
      // cutover.
      hrCombinada: this.buildHoraCombinada(payload),
      retiraNaLoja: isPickup,
      cliente: {
        documento: (payload.customer.cpf || '').replace(/\D/g, ''),
        nome: payload.customer.name || 'Consumidor Final',
        telefone: (payload.customer.whatsapp || '').replace(/\D/g, ''),
        email: payload.customer.email || undefined,
        // JON-17: achado ao testar de verdade contra a AntenorApi em
        // 10/09/2026 -- a doc deles diz que aceita `endereco: null` pra
        // retirada, mas a validacao real (Fastify/JSON Schema) rejeita null
        // com 400 "body/cliente/endereco must be object". A CHAVE precisa
        // ser omitida, nao setada como null. `undefined` some do JSON.
        endereco: isPickup
          ? undefined
          : {
              logradouro: payload.deliveryAddress?.street || '',
              numero: payload.deliveryAddress?.number || '',
              complemento: payload.deliveryAddress?.complement || '',
              bairro: [payload.deliveryAddress?.neighborhood, payload.deliveryAddress?.locality]
                .filter(Boolean)
                .join(' - '),
              cidade: payload.deliveryAddress?.city || '',
              cep: (payload.deliveryAddress?.zipCode || '').replace(/\D/g, ''),
            },
      },
      itens: payload.items.map((item) => {
        // Item pesavel: `quantity` ja e peso real em kg e `unitPrice` ja e por kg.
        const quantidade = Number(item.quantity.toFixed(3))
        const precoUnitario = item.unitPrice

        return {
          // cdProduto e obrigatorio pra AntenorApi (diferente do Solidcom, que
          // casa por EAN se faltar). Sem erpProductId sincronizado, cai no EAN
          // numerico como ultimo recurso -- mesma logica de risco que o
          // Solidcom ja aceitava, so explicitada aqui por ser obrigatorio la.
          cdProduto: item.erpProductId ?? this.parseInteger(item.ean),
          cdEAN: item.ean || undefined,
          quantidade,
          precoUnitario: this.round2(precoUnitario),
          precoTabelaNormal: this.round2(item.listUnitPrice ?? item.unitPrice),
        }
      }),
    }
  }

  private paymentMethodLabel(paymentMethod: string): string {
    const labels: Record<string, string> = {
      CASH: 'Dinheiro',
      PIX: 'Pix',
      CARD: 'Cartao na entrega',
      VOUCHER: 'Vale/Ticket Alimentacao',
    }
    return labels[paymentMethod] || paymentMethod
  }

  async getOrderContract(orderId: string) {
    const snapshot = await this.prisma.auditLog.findFirst({
      where: {
        entity: 'ORDER_SYNC_SOLIDCOM',
        entityId: orderId,
        action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
      },
      orderBy: { createdAt: 'desc' },
    })

    if (snapshot?.changes) {
      try {
        const parsed = JSON.parse(snapshot.changes) as {
          contract?: InternalOrderContract
          externalPreview?: SolidcomPedidoDto
        }

        if (parsed.contract) {
          return {
            found: true,
            orderId,
            source: 'snapshot',
            contract: parsed.contract,
            externalPreview: parsed.externalPreview || this.mapToSolidcomPedido(parsed.contract),
          }
        }
      } catch {
        // fallback para reconstrucao ao vivo abaixo
      }
    }

    const contract = await this.buildLiveOrderContract(orderId)

    if (!contract) {
      return {
        found: false,
        orderId,
      }
    }

    return {
      found: true,
      orderId,
      source: 'live',
      contract,
      externalPreview: this.mapToSolidcomPedido(contract),
    }
  }

  /** Monta o contrato a partir do estado atual do pedido, ignorando snapshots. */
  private async buildLiveOrderContract(orderId: string): Promise<InternalOrderContract | null> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: { select: CUSTOMER_SAFE_SELECT },
        items: {
          include: {
            product: true,
          },
        },
      },
    })

    if (!order) {
      return null
    }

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
      deliveryAddress: (order.addressSnapshot as InternalOrderAddressContract | null) ?? null,
      scheduledFor: order.scheduledFor ? order.scheduledFor.toISOString() : null,
      items: order.items.map((item) => ({
        productId: item.productId,
        erpProductId: item.product?.erpProductId ?? null,
        productName: item.product?.name || null,
        ean: item.product?.ean || null,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
        scannedCode: null,
        substitutionPolicy: item.substitutionPolicy || 'ALLOW',
      })),
    }
  }

  async listOrderContractSnapshots(orderId: string, limit = 10) {
    const take = Math.max(1, Math.min(limit, 30))
    const logs = await this.prisma.auditLog.findMany({
      where: {
        entity: 'ORDER_SYNC_SOLIDCOM',
        entityId: orderId,
        action: {
          in: ['INTERNAL_ORDER_CONTRACT_SNAPSHOT', 'INTERNAL_ORDER_CANCELLATION_SNAPSHOT'],
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    })

    return {
      orderId,
      total: logs.length,
      items: logs
        .map((log) => {
          const parsed = this.parseAuditChanges<{
            contract?: InternalOrderContract
            externalPreview?: SolidcomPedidoDto
            externalOrderNumber?: number
            reason?: string
          }>(log.changes)

          if (!parsed.contract && !parsed.externalPreview) {
            return null
          }

          return {
            id: log.id,
            action: log.action,
            createdAt: log.createdAt,
            contract: parsed.contract || null,
            externalPreview: parsed.externalPreview || null,
            externalOrderNumber: parsed.externalOrderNumber || parsed.externalPreview?.numero || null,
            reason: parsed.reason || null,
          }
        })
        .filter((item): item is NonNullable<typeof item> => item !== null),
    }
  }

  async getRemoteOrder(orderId: string) {
    if (!(await this.integrationModules.isEnabled('solidcom'))) {
      return {
        found: false,
        orderId,
        reason: 'Modulo Solidcom desativado',
      }
    }

    const externalOrderNumber = await this.resolveExternalOrderNumber(orderId)
    const remoteOrder = await this.solidcomERPService.getOrder(externalOrderNumber)

    return {
      found: true,
      orderId,
      externalOrderNumber,
      remoteOrder,
    }
  }

  async reconcileOrdersByPeriod(from: string, to: string) {
    if (!(await this.integrationModules.isEnabled('solidcom'))) {
      return {
        period: { from, to },
        summary: { total: 0, matched: 0, localOnly: 0, remoteOnly: 0 },
        items: [],
        note: 'Modulo Solidcom desativado',
      }
    }

    const remoteOrders = await this.solidcomERPService.getOrdersByPeriod(from, to)

    const remoteByNumber = new Map<number, unknown>()
    for (const ro of remoteOrders) {
      const row = ro as Record<string, unknown>
      const num = Number(row['numero'] ?? row['cdPedido'] ?? row['numero_pedido'] ?? 0)
      if (num > 0) remoteByNumber.set(num, ro)
    }

    const snapshots = await this.prisma.auditLog.findMany({
      where: {
        entity: 'ORDER_SYNC_SOLIDCOM',
        action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
        createdAt: {
          gte: new Date(from),
          lte: new Date(to),
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    })

    const reconciled: Array<{
      orderId: string
      externalOrderNumber: number | null
      status: 'matched' | 'local_only' | 'remote_only'
      localSnapshot: unknown
      remoteOrder: unknown | null
    }> = []

    const matchedExternalNumbers = new Set<number>()

    for (const snap of snapshots) {
      const parsed = this.parseAuditChanges<{ externalPreview?: { numero?: number } }>(snap.changes)
      const externalNumber = parsed.externalPreview?.numero ?? null

      if (externalNumber && remoteByNumber.has(externalNumber)) {
        matchedExternalNumbers.add(externalNumber)
        reconciled.push({
          orderId: snap.entityId,
          externalOrderNumber: externalNumber,
          status: 'matched',
          localSnapshot: parsed,
          remoteOrder: remoteByNumber.get(externalNumber),
        })
      } else {
        reconciled.push({
          orderId: snap.entityId,
          externalOrderNumber: externalNumber,
          status: 'local_only',
          localSnapshot: parsed,
          remoteOrder: null,
        })
      }
    }

    for (const [num, ro] of remoteByNumber.entries()) {
      if (!matchedExternalNumbers.has(num)) {
        reconciled.push({
          orderId: '',
          externalOrderNumber: num,
          status: 'remote_only',
          localSnapshot: null,
          remoteOrder: ro,
        })
      }
    }

    const matched = reconciled.filter((r) => r.status === 'matched').length
    const localOnly = reconciled.filter((r) => r.status === 'local_only').length
    const remoteOnly = reconciled.filter((r) => r.status === 'remote_only').length

    return {
      period: { from, to },
      summary: { total: reconciled.length, matched, localOnly, remoteOnly },
      items: reconciled,
    }
  }

  async syncCancelledOrder(payload: InternalOrderContract, reason?: string) {
    // A AntenorApi tem precedencia quando ligada: e a unica das duas que
    // consegue cancelar de verdade. A `PutCancelamentoPedido` do Solidcom
    // recebe `cdPedido` como int32 e o nosso numero tem 12 digitos -- sempre
    // devolveu 400, ou seja, nenhum pedido nunca foi cancelado no ERP por ali.
    const viaAntenorApi = await this.integrationModules.isEnabled('antenorapi')

    if (!viaAntenorApi && !(await this.integrationModules.isEnabled('solidcom'))) {
      await this.logSyncEvent('CANCEL_ORDER_SKIPPED_MODULE_DISABLED', payload.orderId, {
        reason: 'Nenhum conector de ERP ativo',
      })
      return
    }

    const externalOrderNumber = await this.resolveExternalOrderNumber(payload.orderId, payload)

    await this.logSyncEvent('INTERNAL_ORDER_CANCELLATION_SNAPSHOT', payload.orderId, {
      contract: payload,
      externalOrderNumber,
      reason: reason || null,
      connector: viaAntenorApi ? 'ANTENORAPI' : 'SOLIDCOM',
    })

    if (viaAntenorApi) {
      try {
        await this.antenorApi.cancelOrder(externalOrderNumber, reason)
        await this.logSyncEvent('CANCEL_ORDER_SUCCESS', payload.orderId, {
          externalOrderNumber,
          reason: reason || null,
          connector: 'ANTENORAPI',
        })
        return
      } catch (error) {
        // Pedido ja faturado no PDV: a recusa esta CERTA -- cancelar geraria
        // furo fiscal. Nao e falha de integracao e nao entra na fila de
        // retentativa; repetir amanha continuaria dando 409. Fica registrado
        // pra alguem tratar o estorno no caixa.
        if (error instanceof OrderAlreadyInvoicedError) {
          await this.logSyncEvent('CANCEL_ORDER_REFUSED_ALREADY_INVOICED', payload.orderId, {
            externalOrderNumber,
            reason: reason || null,
            connector: 'ANTENORAPI',
          })
          this.logger.warn(
            `Pedido ${payload.orderId} (${externalOrderNumber}) ja faturado no PDV -- estorno tem que ser feito no caixa.`,
          )
          return
        }

        // Nunca chegou ao ERP: nao ha o que cancelar la. Cancelar so do nosso
        // lado e o comportamento correto, nao um erro a repetir.
        if (error instanceof OrderNotFoundInErpError) {
          await this.logSyncEvent('CANCEL_ORDER_SKIPPED_NOT_IN_ERP', payload.orderId, {
            externalOrderNumber,
            reason: reason || null,
            connector: 'ANTENORAPI',
          })
          return
        }

        const textoErro = this.stringifyError(error)
        await this.logSyncEvent('CANCEL_ORDER_FAILED', payload.orderId, {
          externalOrderNumber,
          reason: reason || null,
          connector: 'ANTENORAPI',
          error: textoErro,
        })
        this.logger.warn(`Falha ao cancelar pedido ${payload.orderId} na AntenorApi`, error)
        return
      }
    }

    try {
      await this.solidcomERPService.cancelOrder(externalOrderNumber, reason)
      await this.logSyncEvent('CANCEL_ORDER_SUCCESS', payload.orderId, {
        externalOrderNumber,
        reason: reason || null,
        connector: 'SOLIDCOM',
      })
    } catch (error) {
      const reasonText = this.stringifyError(error)
      await this.logSyncEvent('CANCEL_ORDER_FAILED', payload.orderId, {
        externalOrderNumber,
        reason: reason || null,
        error: reasonText,
      })
      this.logger.warn(`Falha ao cancelar pedido ${payload.orderId} na integracao ERP`, error)
    }
  }

  /**
   * Reenvia ao ERP um pedido que ficou sem DAV (01/10/2026). Antes so tentava
   * pelo Solidcom -- desligado desde o cutover --, entao com a AntenorApi nao
   * havia reenvio nenhum: pedido recusado ficava sem DAV para sempre, calado.
   * AntenorApi e idempotente por cdEcomPedido (devolve o mesmo DAV), entao
   * reenviar e seguro; Solidcom so entra se a AntenorApi falhar e ele estiver ligado.
   * Remonta o pedido a partir do estado atual, nao do payload que ja falhou.
   */
  /** Repete no ERP o cancelamento que falhou (aparece na tela Integracoes). */
  async retryCancelSync(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { status: true, cancellationReason: true } })
    if (!order) return { orderId, retried: false, reason: 'Pedido nao encontrado.' }
    if (order.status !== 'CANCELLED') return { orderId, retried: false, reason: 'Pedido nao esta cancelado.' }
    const contract = await this.buildLiveOrderContract(orderId)
    if (!contract) return { orderId, retried: false, reason: 'Pedido nao encontrado para reprocessar.' }
    await this.syncCancelledOrder(contract, order.cancellationReason || 'Pedido cancelado')
    const last = await this.prisma.auditLog.findFirst({
      where: { entityId: orderId, action: { startsWith: 'CANCEL_ORDER_' } },
      orderBy: { createdAt: 'desc' },
      select: { action: true },
    })
    const success = last?.action === 'CANCEL_ORDER_SUCCESS' || last?.action === 'CANCEL_ORDER_SKIPPED_NOT_IN_ERP'
    return { orderId, retried: true, success, reason: success ? undefined : last?.action }
  }

  /**
   * O pedido ja tem cupom valendo no caixa? Consultado ao abrir o cancelamento
   * (30/12/2026): o 102276 foi faturado no PDV sem ter saido da separacao no
   * app, e foi cancelado aqui 44 min depois com o cupom valendo la.
   */
  async pdvReceipt(context: Partial<TenantContext> | undefined, orderId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, ...tenantStoreWhere(context) }, select: { erpDav: true } })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')
    if (!order.erpDav) return { state: 'NONE' as const }
    if (!(await this.integrationModules.isEnabled('antenorapi'))) return { state: 'UNKNOWN' as const }
    let timer: NodeJS.Timeout | undefined
    try {
      const status = await Promise.race([
        this.antenorApi.getOrderStatus(await this.resolveExternalOrderNumber(orderId)),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('tempo esgotado')), 8000) }),
      ])
      // Buscado pelo nosso numero; o DAV da resposta tem que ser o do pedido.
      if (status && String(status.numeroDAV ?? '').trim() !== String(order.erpDav).trim()) return { state: 'UNKNOWN' as const }
      const sale = status?.faturamento
      if (!sale || status.cancelamento || status.statusGeral === 'CANCELADO_NA_RETAGUARDA') return { state: 'NONE' as const }
      return {
        state: 'VALID' as const,
        number: sale.numeroCupom ?? null,
        value: sale.valorCupom ?? null,
        cashier: sale.caixaPDV ?? null,
        payment: (sale.meiosDePagamento || []).map((m) => m.descricaoModalidade).filter(Boolean).join(' + ') || null,
      }
    } catch {
      return { state: 'UNKNOWN' as const }
    } finally {
      clearTimeout(timer)
    }
  }

  async retryOrderSync(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { erpDav: true, status: true } })
    if (!order) return { orderId, retried: false, reason: 'Pedido nao encontrado.' }
    if (order.erpDav) return { orderId, retried: false, success: true, reason: 'Pedido ja tem DAV.' }
    if (['CANCELLED', 'REFUNDED'].includes(order.status)) return { orderId, retried: false, reason: 'Pedido cancelado.' }

    const contract = await this.buildLiveOrderContract(orderId)
    if (!contract) return { orderId, retried: false, reason: 'Pedido nao encontrado para reprocessar.' }

    const antenorapiEnabled = await this.integrationModules.isEnabled('antenorapi')
    const solidcomEnabled = await this.integrationModules.isEnabled('solidcom')
    if (!antenorapiEnabled && !solidcomEnabled) return { orderId, retried: false, reason: 'Nenhum conector de ERP ligado.' }

    let reason: string | undefined
    if (antenorapiEnabled) {
      const result = await this.syncCreatedOrderViaAntenorApi(contract)
      if (result.ok) return { orderId, retried: true, success: true }
      reason = result.reason
    }
    if (solidcomEnabled) {
      const result = await this.syncCreatedOrderViaSolidcom(contract)
      if (result.ok) return { orderId, retried: true, success: true }
      reason = reason ? `${reason}; Solidcom: ${result.reason}` : result.reason
    }
    return { orderId, retried: true, success: false, reason }
  }

  private mapToSolidcomPedido(payload: InternalOrderContract): SolidcomPedidoDto {
    const externalNumber = this.toExternalOrderNumber(payload.orderId)

    return {
      cnpj: this.defaultCnpj,
      numero: externalNumber,
      data: new Date().toISOString(),
      codEcom: this.defaultCodEcom,
      dav: 0,
      valorFrete: this.round2(payload.delivery),
      valorDesconto: this.round2(payload.discount),
      retiraNaLoja: payload.fulfillmentType === 'PICKUP',
      ecommerceSolidcon: true,
      ecommerceSolidconStatus: 1,
      // `obs` e `cliente.endereco` NAO podem ser null: o GravaPedido do
      // Solidcom (Dorsal/Pedido.cs, linhas 111 e 148) chama .Length neles sem
      // checagem de nulo e devolve 400 "Object reference not set to an
      // instance of an object" -- que foi o que travou todo pedido em 17/08.
      // String vazia passa; so nao pode ser null.
      obs: this.buildPedidoObs(payload),
      cep: (payload.deliveryAddress?.zipCode || '').replace(/\D/g, '').slice(0, 8),
      hrCombinada: this.buildHoraCombinada(payload),
      referencia: `PDV-${externalNumber}`,
      cliente: {
        cpf: this.parseCpf(payload.customer.cpf),
        nome: payload.customer.name || 'BALCAO',
        telefone: (payload.customer.whatsapp || '').replace(/\D/g, '').slice(0, 12),
        endereco: {
          logradouro: payload.deliveryAddress?.street || '',
          numero: payload.deliveryAddress?.number || '',
          complemento: payload.deliveryAddress?.complement || '',
          // CEP como 25750-222 cobre varios pontos ("Chafariz" a "Cond.
          // Bosque das Mangueiras") -- sem anexar a localidade escolhida aqui,
          // o separador so via o bairro generico ("Pedro do Rio") e nao sabia
          // qual dos pontos era o pedido de verdade.
          bairro: [payload.deliveryAddress?.neighborhood, payload.deliveryAddress?.locality]
            .filter(Boolean)
            .join(' - '),
          cidade: payload.deliveryAddress?.city || '',
          cep: (payload.deliveryAddress?.zipCode || '').replace(/\D/g, ''),
          estado: payload.deliveryAddress?.state || '',
        },
      },
      itens: payload.items.map((item, index) => {
        const scaleData = this.parseScaleBarcode(item.scannedCode)
        const hasScaleLabel = Boolean(scaleData)
        const cdProduto = hasScaleLabel ? scaleData!.productCode : this.parseInteger(item.productId)

        // Item pesavel: OrderItem.quantity ja e peso real em kg e unitPrice ja
        // e por kg (ver PricingService.quote) -- sem conversao por step.
        const quantityRaw = hasScaleLabel
          ? scaleData!.totalValue / Math.max(item.unitPrice, 0.0001)
          : item.quantity
        const quantity = Number(quantityRaw.toFixed(3))
        const valorUnitario = item.unitPrice

        return {
          numero: index + 1,
          ean: this.parseInteger(item.ean),
          cdProduto,
          inCodigoInterno: cdProduto > 0,
          nmProduto: item.productName || `Produto ${index + 1}`,
          quantidade: quantity,
          quantidadeAtendida: quantity,
          valorUnitario: this.round2(valorUnitario),
          valorDesconto: 0,
        }
      }),
    }
  }

  /** Observacao que a loja le na separacao/caixa. Cortada em 500 por nossa
   *  conta -- o truncamento do lado deles e justamente o trecho bugado. */
  private buildPedidoObs(payload: InternalOrderContract): string {
    const paymentLabels: Record<string, string> = {
      CASH: 'Dinheiro',
      PIX: 'PIX',
      CARD: 'Cartao na entrega',
      VOUCHER: 'Vale/Ticket Alimentacao',
    }
    const payment = paymentLabels[payload.paymentMethod] || payload.paymentMethod

    // O DAV nao leva desconto: sem isto o caixa cobraria o cupom do cliente (30/12/2026).
    const discount = Number(payload.discount) > 0 ? `APLICAR DESCONTO DE R$ ${Number(payload.discount).toFixed(2).replace('.', ',')}` : null

    return [discount, payload.notes?.trim(), this.buildDeliveryLabel(payload), this.buildTrocaLabel(payload), payment ? `Pgto: ${payment}` : null]
      .filter(Boolean)
      .join(' / ')
      .slice(0, 500)
  }

  /**
   * Taxa de entrega / frete gratis no `obs`, que e o que o caixa ve ao puxar
   * o DAV no PDV. O app antigo da Solidcom escrevia "PRIMEIRO PEDIDO" aqui
   * (conferido em tbPedido, 25/09/2026) e a loja se guiava por isso pra nao
   * cobrar entrega. Retirada nao leva nada: o PDV ja mostra "Retirada na Loja".
   */
  private buildDeliveryLabel(payload: InternalOrderContract): string | null {
    if (payload.fulfillmentType === 'PICKUP') return null
    if (payload.delivery > 0) return `TAXA DE ENTREGA: R$ ${payload.delivery.toFixed(2).replace('.', ',')}`
    if (payload.freeShippingReason === 'FIRST_ORDER') return 'PRIMEIRO PEDIDO - FRETE GRÁTIS'
    return 'FRETE GRÁTIS'
  }

  /**
   * Resume, pra `obs` do pedido, se o cliente aceita substituicao de item.
   *
   * O dado existe por item (`OrderItem.substitutionPolicy`, o cliente escolhe
   * no carrinho) e nunca era enviado -- o separador da loja abria o pedido no
   * PDV sem saber se podia trocar. Substituir sem permissao gera devolucao;
   * nao substituir quando o cliente aceitava perde a venda do item.
   *
   * Resumo e nao lista, de proposito: o detalhe por produto e' o nosso
   * `picking-app` que mostra. No Dorsal o separador so precisa da regra geral.
   */
  private buildTrocaLabel(payload: InternalOrderContract): string | null {
    const itens = payload.items || []
    if (itens.length === 0) return null
    const aceitam = itens.filter((item) => (item.substitutionPolicy || 'ALLOW') === 'ALLOW').length
    if (aceitam === itens.length) return 'Aceita troca: Sim'
    if (aceitam === 0) return 'Aceita troca: Nao'
    return `Aceita troca: Parcial (${aceitam}/${itens.length} itens)`
  }

  /** Guarda o DAV pro separador conseguir puxar o pedido no PDV. */
  private async persistErpDav(orderId: string, dav: string | null) {
    if (!dav) return
    await this.prisma.order
      .update({ where: { id: orderId }, data: { erpDav: dav } })
      .catch((error) => this.logger.warn(`Falha ao gravar DAV do pedido ${orderId}`, error))
  }

  /** Minutos entre o pedido e a hora combinada quando o cliente nao agenda. */
  private static readonly ASAP_LEAD_MINUTES = 15

  private buildHoraCombinada(payload: InternalOrderContract): string {
    if (payload.scheduledFor) {
      return new Date(payload.scheduledFor).toISOString()
    }

    const asap = new Date(Date.now() + OrderOrchestrationService.ASAP_LEAD_MINUTES * 60 * 1000)
    return asap.toISOString()
  }

  private parseScaleBarcode(scannedCode?: string | null): ScaleBarcodeParsingResult | null {
    if (!scannedCode) return null
    const clean = scannedCode.replace(/\D/g, '')
    if (clean.length !== 13 || !clean.startsWith('2')) return null

    const productCode = Number(clean.slice(1, 7))
    const totalValue = Number(clean.slice(7, 12)) / 100

    if (!Number.isFinite(productCode) || productCode <= 0 || !Number.isFinite(totalValue)) {
      return null
    }

    return { productCode, totalValue }
  }

  private async logSyncEvent(action: string, orderId: string, changes: Record<string, unknown>) {
    await this.prisma.auditLog.create({
      data: {
        action,
        entity: 'ORDER_SYNC_SOLIDCOM',
        entityId: orderId,
        changes: JSON.stringify(changes),
      },
    })
  }

  /**
   * Pedidos esperando o caixa, pro agente da loja consultar no banco deles.
   *
   * Lista curta de proposito: o agente pergunta AQUI primeiro e so entao
   * consulta o `DORSAL` por esses DAVs. O inverso -- varrer a `tbPedido` deles
   * por janela de tempo -- obrigaria a raciocinar sobre janela, fuso e pedido
   * antigo, e cada um desses e um jeito de errar.
   *
   * `erpDav` obrigatorio porque e a chave da consulta la (`nrSeqPAF`); pedido
   * que nao sincronizou nao tem DAV e tambem nao existe no PDV pra ser
   * faturado.
   */
  async listPendingInvoice(context?: Partial<TenantContext>) {
    return this.prisma.order.findMany({
      where: {
        ...tenantStoreWhere(context),
        status: 'READY_FOR_CHECKOUT',
        erpDav: { not: null },
      },
      select: { id: true, erpDav: true, fulfillmentType: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
  }

  /**
   * O PDV faturou: libera o pedido pra proxima etapa e avisa o cliente.
   *
   * O sinal e `hrRegistro` da `DORSAL.tbPedido` -- preenchido no fechamento em
   * 386 de 386 pedidos fechados e em nenhum nao-fechado.
   * `EcommerceSolidconStatus` NAO serve no nosso caminho: pedido nosso fica em
   * `1` mesmo faturado, porque a transicao `5 -> 6` pertence a esteira do app
   * coletor, que a gente pula de proposito. Ver docs/solidcom-api.md.
   *
   * Idempotente: o agente roda em loop e pode reportar o mesmo pedido duas
   * vezes (reenvio, retry, duas instancias abertas). Chamar de novo depois de
   * ja ter avancado e no-op, nao erro -- senao o agente ficaria logando falha
   * pra sempre no mesmo pedido.
   */
  /**
   * Direcao inversa do faturamento: o operador cancelou o pedido NO PDV.
   *
   * O `markInvoiced` cobre "a venda fechou". Faltava o simetrico -- e a
   * assimetria era silenciosa: a AntenorApi passou a devolver
   * `statusGeral: CANCELADO_NA_RETAGUARDA` na v1.6.0 e nada do nosso lado lia
   * isso. O pedido morria no ERP e continuava vivo aqui: o separador podia
   * separar, o entregador podia sair com ele, e o cliente so descobria quando
   * nao chegasse -- ou pior, chegasse sem cupom.
   *
   * Chamado pelo agente de faturamento (hoje) ou pelo webhook (JON-23).
   */
  async markCancelledInErp(
    context: Partial<TenantContext> | undefined,
    orderId: string,
    dados: { canceladoEm?: string; motivo?: string; dav?: string } = {},
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...tenantStoreWhere(context) },
      select: { id: true, status: true, erpDav: true },
    })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')

    if (order.status === 'CANCELLED') {
      return { orderId, status: order.status, jaEstava: true }
    }

    // Pedido ja entregue nao volta atras por cancelamento na retaguarda: a
    // mercadoria saiu e o cliente recebeu. Cancelar aqui reescreveria o
    // historico dele para algo que nao aconteceu. Registra a divergencia para
    // alguem olhar, e nao mexe no estado.
    const jaEntregue = ['DELIVERED', 'COMPLETED', 'PICKED_UP'].includes(order.status)
    if (jaEntregue) {
      await this.logSyncEvent('ERP_CANCEL_DIVERGENCE_ORDER_ALREADY_DELIVERED', orderId, {
        localStatus: order.status,
        dav: dados.dav ?? order.erpDav ?? null,
        canceladoEm: dados.canceladoEm ?? null,
        motivo: dados.motivo ?? null,
      })
      this.logger.warn(
        `Pedido ${orderId} cancelado no ERP mas ja consta ${order.status} aqui -- divergencia registrada, estado preservado.`,
      )
      return { orderId, status: order.status, divergencia: true }
    }

    await this.prisma.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } })
    await this.prisma.orderEvent.create({
      data: {
        tenantId: context?.tenantId || DEFAULT_TENANT_ID,
        storeId: context?.storeId || DEFAULT_STORE_ID,
        orderId,
        type: 'order.cancelled_in_erp',
        payload: {
          statusAnterior: order.status,
          dav: dados.dav ?? order.erpDav ?? null,
          canceladoEm: dados.canceladoEm ?? null,
          motivo: dados.motivo ?? null,
        },
        actorType: 'SYSTEM',
      },
    })

    // O cliente precisa saber. Nao bloqueia a resposta: falha de push nao pode
    // impedir o cancelamento de ser gravado, senao o agente reprocessa em loop.
    this.notificationsService.notifyOrderStatusChange(orderId, 'CANCELLED').catch(() => {})

    return { orderId, status: 'CANCELLED', jaEstava: false }
  }

  /**
   * Compara o que o cliente pediu com o que o PDV realmente faturou.
   *
   * Existe pelo item pesavel: o cliente aprova 0,800 kg, a balanca do caixa da
   * 0,845 kg, e o cupom cobra o peso real. Ate agora o historico do cliente
   * mostrava o valor estimado, nao o cobrado -- e em supermercado isso e a
   * regra, nao a excecao.
   *
   * Grava o resultado como evento do pedido em vez de sobrescrever o total: o
   * valor que o cliente aprovou e o valor que ele pagou sao dois fatos, e
   * apagar o primeiro tira a chance de alguem conferir a diferenca depois.
   */
  async reconcileInvoicedOrder(
    context: Partial<TenantContext> | undefined,
    orderId: string,
  ): Promise<{ orderId: string; reconciliacao: Reconciliacao } | { orderId: string; motivo: string }> {
    if (!(await this.integrationModules.isEnabled('antenorapi'))) {
      return { orderId, motivo: 'Conector AntenorApi desativado.' }
    }

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...tenantStoreWhere(context) },
      select: {
        id: true,
        erpDav: true,
        discount: true,
        items: {
          select: {
            status: true,
            quantity: true,
            fulfilledQuantity: true,
            unitPrice: true,
            finalUnitPrice: true,
            finalSubtotal: true,
            product: { select: { erpProductId: true, ean: true, secondaryEans: true, name: true } },
          },
        },
      },
    })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')

    const externalOrderNumber = await this.resolveExternalOrderNumber(orderId)
    const faturados = await this.antenorApi.getInvoicedItems(externalOrderNumber)

    if (!faturados) {
      // Sem cupom ainda: nao e erro. O pedido pode nem ter passado no caixa.
      return { orderId, motivo: 'Pedido ainda nao faturado no PDV.' }
    }
    // Cupom sem nenhum item registrado (03/10/2026): o caixa grava o cabecalho
    // antes dos itens, e a conferencia que roda no instante do faturamento lia
    // a lista vazia. Gravava "nenhum item saiu no cupom" de vez (102121 e
    // 102122, entregues e cobrados certo) e o agendador nunca conferia de novo.
    // Agora nao grava nada e o PdvPaymentScheduler tenta de novo em 15 min.
    // Item cancelado no caixa conta como registrado: isso e divergencia real.
    if (!faturados.some((i) => Number(i.qtdFaturada) > 0 || i.canceladoNoCaixa)) {
      return { orderId, motivo: 'Cupom ainda sem itens registrados no PDV.' }
    }

    // Como o caixa recebeu (forma, valor do cupom, nota). Opcional: sem isso a
    // conferencia dos itens continua valendo.
    const statusPdv = await this.antenorApi.getOrderStatus(externalOrderNumber).catch(() => null)
    const fat = statusPdv?.faturamento

    // Contra o que foi SEPARADO, desde 30/12/2026 (antes, contra o pedido do
    // site): ver common/order-reconciliation.ts.
    const reconciliacao = reconcileInvoicedItems(order.items.map(itemSeparado), faturados, {
      valorCupom: fat?.valorCupom,
      desconto: Number(order.discount || 0),
    })

    // Cupom ainda sendo registrado (08/10/2026). O item cortado na separacao
    // chega ao cupom na hora, ja cancelado (vem do DAV), e os vendidos entram
    // conforme o caixa passa. A conferencia que roda no faturamento via so os
    // cancelados e gravava "nada foi cobrado" de vez: 102125, 102126, 102128 e
    // 102129, todos cobrados certo. Divergencia so e gravada com o cupom
    // fechado ha CUPOM_ESTAVEL_MS; antes disso o PdvPaymentScheduler confere
    // de novo (a cada 15 min). Cupom que confere grava na hora.
    if (reconciliacao.temDivergencia) {
      const faturadoEm = await this.prisma.orderEvent.findFirst({
        where: { orderId, type: 'order.invoiced' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      })
      if (faturadoEm && Date.now() - faturadoEm.createdAt.getTime() < CUPOM_ESTAVEL_MS) {
        return { orderId, motivo: 'Cupom fechado agora; confere de novo na proxima rodada.' }
      }
    }

    await this.prisma.orderEvent.create({
      data: {
        tenantId: context?.tenantId || DEFAULT_TENANT_ID,
        storeId: context?.storeId || DEFAULT_STORE_ID,
        orderId,
        type: reconciliacao.temDivergencia
          ? 'order.invoice_diverged'
          : 'order.invoice_reconciled',
        payload: {
          dav: order.erpDav,
          totalSeparado: reconciliacao.totalSeparado,
          totalFaturado: reconciliacao.totalFaturado,
          diferenca: reconciliacao.diferenca,
          itens: reconciliacao.itens,
          pagamento: fat
            ? {
                valorCupom: fat.valorCupom ?? null,
                valorTroco: fat.valorTroco ?? null,
                numeroCupom: fat.numeroCupom ?? null,
                caixaPDV: fat.caixaPDV ?? null,
                chaveNFCe: fat.chaveNFCe ?? null,
                meios: (fat.meiosDePagamento || []).map((m) => ({ descricao: m.descricaoModalidade || '', valor: m.valor ?? 0, troco: m.troco ?? 0 })),
              }
            : null,
        },
        actorType: 'SYSTEM',
      },
    })

    if (reconciliacao.temDivergencia) {
      this.logger.warn(
        `Pedido ${orderId} (DAV ${order.erpDav}): cobrado R$ ${reconciliacao.totalFaturado} contra R$ ${reconciliacao.totalSeparado} separados (diferenca R$ ${reconciliacao.diferenca}).`,
      )
    }

    return { orderId, reconciliacao }
  }

  async markInvoiced(
    context: Partial<TenantContext> | undefined,
    orderId: string,
    dados: { hrRegistro?: string; coo?: number; nrCupom?: number },
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...tenantStoreWhere(context) },
      select: { id: true, status: true, fulfillmentType: true, erpDav: true },
    })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')

    // Retirada nao vira "pronto pra entrega": o cliente e quem busca, e o
    // aviso que ele recebe e outro.
    const proximo = order.fulfillmentType === 'PICKUP' ? 'READY_FOR_PICKUP' : 'READY_FOR_DELIVERY'

    if (order.status === proximo) {
      return { orderId, status: order.status, jaEstava: true }
    }
    if (order.status !== 'READY_FOR_CHECKOUT') {
      throw new BadRequestException(
        `Pedido em ${order.status}: so pedido aguardando o caixa pode ser marcado como faturado.`,
      )
    }

    // Claim atomico: o Notificador roda em varios PCs da loja e o webhook da
    // AntenorApi chega pelo mesmo caminho -- dois avisos simultaneos passavam
    // os dois pela checagem acima e gravavam evento/notificacao em dobro.
    const claim = await this.prisma.order.updateMany({
      where: { id: orderId, status: 'READY_FOR_CHECKOUT' },
      data: { status: proximo },
    })
    if (claim.count !== 1) {
      return { orderId, status: proximo, jaEstava: true }
    }
    await this.prisma.orderEvent.create({
      data: {
        tenantId: context?.tenantId || DEFAULT_TENANT_ID,
        storeId: context?.storeId || DEFAULT_STORE_ID,
        orderId,
        type: 'order.invoiced',
        payload: {
          status: proximo,
          dav: order.erpDav,
          hrRegistro: dados.hrRegistro ?? null,
          coo: dados.coo ?? null,
          nrCupom: dados.nrCupom ?? null,
        },
        actorType: 'SYSTEM',
      },
    })

    // Nao bloqueia a resposta: falha de push nao pode impedir o pedido de
    // avancar, senao o agente reprocessa em loop por causa de notificacao.
    this.notificationsService.notifyOrderStatusChange(orderId, proximo).catch(() => {})

    // Pedido faturado no PDV entra na fila compartilhada de entrega neste
    // instante -- e a hora de avisar quem esta com o celular na mao.
    if (proximo === 'READY_FOR_DELIVERY') {
      this.notificationsService.notifyDeliveryTeamOrderReady(orderId).catch(() => {})
    }

    // Guarda o que o caixa cobrou (itens, forma, cupom) para a tela
    // Pagamentos. Ate 30/09/2026 isto existia e ninguem chamava. Se a
    // AntenorApi ainda nao tiver o cupom, o PdvPaymentScheduler tenta de novo.
    this.reconcileInvoicedOrder(context, orderId).catch(() => {})

    return { orderId, status: proximo, jaEstava: false }
  }

  /**
   * O PDV faturou um pedido que nao foi enviado ao caixa pelo app (30/12/2026).
   * So registra, uma vez: o status nao muda sozinho, porque a separacao pode
   * estar em andamento. O admin mostra o aviso e a pessoa decide (`linkReceipt`).
   */
  async noteEarlyInvoice(orderId: string, sale: { number?: number | null; value?: number | null } = {}) {
    if (await this.prisma.orderEvent.findFirst({ where: { orderId, type: INVOICED_EARLY }, select: { id: true } })) return false
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { tenantId: true, storeId: true, status: true, erpDav: true } })
    if (!order || !BEFORE_CASHIER.includes(order.status)) return false
    await this.prisma.orderEvent.create({
      data: {
        tenantId: order.tenantId || DEFAULT_TENANT_ID,
        storeId: order.storeId || DEFAULT_STORE_ID,
        orderId,
        type: INVOICED_EARLY,
        payload: { dav: order.erpDav, status: order.status, nrCupom: sale.number ?? null, valorCupom: sale.value ?? null },
        actorType: 'SYSTEM',
      },
    })
    return true
  }

  /**
   * "Vincular ao cupom" do admin: tira da separacao o pedido que ja passou no
   * caixa. Confere o cupom no PDV na hora. Nao avisa o cliente: em geral ele ja
   * foi atendido por fora. Item nao separado fica como esta.
   */
  async linkReceipt(context: Partial<TenantContext> | undefined, orderId: string, actor?: { actorType?: string; actorId?: string | null }) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...tenantStoreWhere(context) },
      select: { id: true, status: true, fulfillmentType: true, erpDav: true, tenantId: true, storeId: true },
    })
    if (!order) throw new NotFoundException('Pedido nao encontrado.')
    if (!BEFORE_CASHIER.includes(order.status)) throw new BadRequestException('Este pedido já saiu da separação. Atualize a tela.')

    const receipt = await this.pdvReceipt(context, orderId)
    if (receipt.state === 'UNKNOWN') throw new BadRequestException('O caixa não respondeu agora. Tente de novo em instantes.')
    if (receipt.state === 'NONE') throw new BadRequestException('Não há cupom valendo no caixa para este pedido.')

    const early = await this.prisma.orderEvent.findFirst({ where: { orderId, type: INVOICED_EARLY }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } })
    const proximo = order.fulfillmentType === 'PICKUP' ? 'READY_FOR_PICKUP' : 'READY_FOR_DELIVERY'
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: proximo } })
      if (claim.count !== 1) throw new BadRequestException('O pedido mudou de etapa agora. Atualize a tela.')
      await tx.pickingTask.updateMany({
        where: { orderId, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        data: { status: 'COMPLETED', completedAt: new Date() },
      })
      await tx.orderEvent.create({
        data: {
          tenantId: order.tenantId || DEFAULT_TENANT_ID,
          storeId: order.storeId || DEFAULT_STORE_ID,
          orderId,
          type: 'order.invoiced',
          payload: { status: proximo, dav: order.erpDav, nrCupom: receipt.number, statusAnterior: order.status, vinculadoNoAdmin: true },
          actorType: actor?.actorType || 'ADMIN',
          actorId: actor?.actorId ?? null,
          // A hora em que o cupom foi visto, e nao a do clique (comissao e tempos).
          ...(early ? { createdAt: early.createdAt } : {}),
        },
      })
    })
    this.reconcileInvoicedOrder(context, orderId).catch(() => {})
    return { orderId, status: proximo, receipt }
  }

  /**
   * Recebe o webhook de mudanca de estado do pedido da AntenorApi (JON-23),
   * que aposenta o polling do agente de faturamento (Notificador/).
   *
   * Resolve o pedido pelo DAV (`numeroDAV`), nao pelo `cdEcomPedido`: o DAV
   * ja e coluna direta (`erpDav`), enquanto `cdEcomPedido` exige reconstruir
   * o numero externo a partir do snapshot do contrato -- mais um lugar pra
   * quebrar sem necessidade, quando o dado que precisamos ja esta pronto.
   *
   * Status desconhecido ou pedido sem DAV correspondente: responde OK sem
   * fazer nada. Devolver erro ali faria a AntenorApi reentregar pra sempre
   * um evento que nunca vai casar (ex.: DAV de pedido de teste antigo).
   */
  /**
   * JON-38 (v1.8.0) manda o ciclo de vida novo num formato diferente do
   * original (JON-23): `evento` no lugar de `statusGeral`, dotted-lowercase
   * no lugar de UPPER_SNAKE, e chaveado por `cdEcomPedido` em vez de
   * `numeroDAV`. Normaliza os dois formatos pro mesmo `status` interno antes
   * de decidir o que fazer -- o resto do metodo nao precisa saber qual
   * formato chegou.
   */
  private static readonly EVENTO_PARA_STATUS: Record<string, string> = {
    'pedido.faturado_pdv': 'FATURADO_NO_PDV',
    'pedido.cancelado_pdv': 'CANCELADO_NO_PDV',
    'pedido.cancelado_retaguarda': 'CANCELADO_NA_RETAGUARDA',
    'pedido.em_separacao': 'EM_SEPARACAO',
    'pedido.separado': 'SEPARADO',
  }

  async handleWebhookStatus(payload: {
    numeroDAV?: string
    cdEcomPedido?: string
    statusGeral?: string
    evento?: string
    cancelamento?: { canceladoEm?: string; motivo?: string }
    faturamento?: { hrRegistro?: string; coo?: number; nrCupom?: number }
  }) {
    const dav = String(payload.numeroDAV || '').trim()
    const status = payload.evento
      ? OrderOrchestrationService.EVENTO_PARA_STATUS[payload.evento] || payload.evento.toUpperCase()
      : String(payload.statusGeral || '').toUpperCase()
    if (!status) return { processado: false, motivo: 'Payload incompleto (numeroDAV/statusGeral ou evento).' }

    if (!dav) {
      // A v1.8.0 (JON-38) ainda nao manda numeroDAV nos eventos novos, so
      // cdEcomPedido -- e nao temos indice pra resolver pedido a partir dele
      // (so existe como hash calculado on-the-fly, nunca gravado). Registra
      // em vez de descartar calado, pra nao virar "evento sumiu sem
      // explicacao" quando alguem for investigar depois.
      await this.logSyncEvent('WEBHOOK_EVENT_UNRESOLVED_NO_DAV', payload.cdEcomPedido || 'desconhecido', {
        evento: payload.evento || payload.statusGeral,
        cdEcomPedido: payload.cdEcomPedido || null,
      })
      return {
        processado: false,
        motivo: `Evento ${status} sem numeroDAV -- pedido nao localizavel a partir so de cdEcomPedido. Pedir pro A1-API incluir numeroDAV tambem.`,
      }
    }

    const order = await this.prisma.order.findFirst({ where: { erpDav: dav }, select: { id: true, status: true } })
    if (!order) return { processado: false, motivo: `Nenhum pedido com DAV ${dav}.` }

    if (status === 'FATURADO_NO_PDV') {
      if (BEFORE_CASHIER.includes(order.status)) {
        await this.noteEarlyInvoice(order.id, { number: payload.faturamento?.nrCupom })
        return { processado: true, orderId: order.id, status: order.status, registrado: INVOICED_EARLY }
      }
      const resultado = await this.markInvoiced(undefined, order.id, payload.faturamento || {})
      return { processado: true, orderId: order.id, ...resultado }
    }
    if (status === 'CANCELADO_NA_RETAGUARDA' || status === 'CANCELADO_NO_PDV') {
      const resultado = await this.markCancelledInErp(undefined, order.id, {
        canceladoEm: payload.cancelamento?.canceladoEm,
        motivo: payload.cancelamento?.motivo,
        dav,
      })
      return { processado: true, orderId: order.id, ...resultado }
    }
    if (status === 'EM_SEPARACAO' || status === 'SEPARADO') {
      // So registro, sem mexer no status do pedido: a separacao real e
      // controlada pelo nosso proprio app de picking, que ja e a fonte de
      // verdade pro cliente e pro admin. Isso e o espelho do que aconteceu
      // no PDV/ERP, util pra auditoria/divergencia, nao pra decisao.
      await this.logSyncEvent(`ERP_STATUS_${status}`, order.id, {})
      return { processado: true, orderId: order.id, registrado: status }
    }

    return { processado: false, motivo: `Status ${status} nao mapeado, ignorado.` }
  }

  private async resolveExternalOrderNumber(orderId: string, payload?: InternalOrderContract): Promise<number> {
    const snapshot = await this.prisma.auditLog.findFirst({
      where: {
        entity: 'ORDER_SYNC_SOLIDCOM',
        entityId: orderId,
        action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
      },
      orderBy: { createdAt: 'desc' },
    })

    const parsed = this.parseAuditChanges<{ externalPreview?: SolidcomPedidoDto }>(snapshot?.changes)
    const snapshotNumber = parsed.externalPreview?.numero

    if (typeof snapshotNumber === 'number' && Number.isFinite(snapshotNumber) && snapshotNumber > 0) {
      return snapshotNumber
    }

    return payload ? this.mapToSolidcomPedido(payload).numero : this.toExternalOrderNumber(orderId)
  }

  private parseAuditChanges<T>(changes?: string | null): T {
    if (!changes) return {} as T

    try {
      return JSON.parse(changes) as T
    } catch {
      return {} as T
    }
  }

  private parseCpf(cpf?: string | null): number {
    if (!cpf) return this.defaultBalcaoCpf
    const digits = cpf.replace(/\D/g, '')
    const numeric = Number(digits)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : this.defaultBalcaoCpf
  }

  private parseInteger(value?: string | null): number {
    if (!value) return 0
    const digits = value.replace(/\D/g, '')
    const numeric = Number(digits)
    return Number.isFinite(numeric) ? numeric : 0
  }

  /**
   * `numero` precisa caber em int32: o PutCancelamentoPedido do Solidcom
   * recebe cdPedido como int32, entao numero maior que isso gera um pedido
   * que NUNCA da pra cancelar pela API deles ("The value 'X' is not valid").
   *
   * Tem que ser deterministico tambem: eles deduplicam por numero, entao um
   * reprocesso precisa cair no mesmo numero em vez de inserir duplicado.
   * Por isso hash do orderId, e nao Date.now().
   */
  private toExternalOrderNumber(orderId: string): number {
    // FNV-1a 32 bits, dobrado pra 31 bits (positivo, cabe em int32).
    let hash = 0x811c9dc5
    for (let i = 0; i < orderId.length; i += 1) {
      hash ^= orderId.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193)
    }
    // >>> 1 mantem positivo e dentro de 2^31-1; 0 nao e numero valido de pedido.
    return (hash >>> 1) || 1
  }

  private round2(value: number): number {
    return Number(value.toFixed(2))
  }

  private stringifyError(error: unknown): string {
    if (error instanceof Error) return error.message
    return String(error)
  }
}
