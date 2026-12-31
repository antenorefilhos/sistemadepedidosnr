import { Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { AxiosError } from 'axios'
import { PrismaService } from '../../common/prisma.service'
import { winstonLogger } from '../../common/logger'
import { TelegramService } from '../notifications/telegram.service'
import { AntenorApiService } from './antenor-api.service'
import { IntegrationModulesService } from './integration-modules.service'

/** Uma tentativa por minuto: ~5 h. */
export const MAX_ITEMS_SYNC_TRIES = 300
/** So avisa a loja na 2a falha: a 1a costuma se resolver no minuto seguinte. */
const ALERT_AT_TRY = 2
const CUT_STATUSES = ['MISSING', 'SUBSTITUTED', 'CANCELLED']

type PickedItem = {
  status: string
  quantity: number
  fulfilledQuantity: unknown
  cutReason: string | null
  addedByPicker?: boolean
  unitPrice?: number
  product: { erpProductId: number | null; ean?: string | null } | null
}

/**
 * Uma linha por produto do ERP. O mesmo produto pode ser duas linhas do pedido
 * (o separador inclui "mais um"); mandadas separadas, a ultima venceria la.
 * Trocado e cortado vao como cancelado: antes o trocado ia com quantidade zero
 * e sem o cancelamento.
 */
export function erpItemsPayload(items: PickedItem[]) {
  const byProduct = new Map<number, { quantidade: number; ativo: boolean; motivo?: string; novo?: { precoUnitario: number; ean: string } }>()
  for (const item of items) {
    const id = item.product?.erpProductId
    if (id == null) continue
    const line = byProduct.get(id) || { quantidade: 0, ativo: false }
    if (CUT_STATUSES.includes(item.status)) {
      line.motivo ||= item.cutReason || undefined
    } else {
      line.quantidade += Number(item.fulfilledQuantity ?? item.quantity)
      line.ativo = true
      // Sem preco e EAN, a API consulta o catalogo inteiro (9 a 15 s) e o caixa abre o DAV antes.
      if (item.addedByPicker && item.unitPrice && item.product?.ean) line.novo = { precoUnitario: Number(item.unitPrice.toFixed(2)), ean: item.product.ean }
    }
    byProduct.set(id, line)
  }
  return [...byProduct].map(([erpProductId, line]) => ({
    erpProductId,
    quantidade: Number(line.quantidade.toFixed(3)),
    cancelado: !line.ativo,
    motivoCorte: line.ativo ? undefined : line.motivo,
    ...(line.novo || {}),
  }))
}

/**
 * Leva o ajuste da separacao (peso, corte, troca) ao ERP e insiste ate chegar.
 *
 * 27/12/2026, DAV 102284: o envio era uma tentativa so, sem aviso. A AntenorApi
 * estava instavel, a tentativa estourou o tempo e, 9 min depois, o caixa puxou o
 * pedido como o cliente fez no site -- cobrou item em falta. Agora o pedido fica
 * PENDING no banco (sobrevive a reinicio), a fila tenta a cada minuto, o app de
 * separacao avisa e a loja recebe no Telegram. O PUT e idempotente por produto e
 * responde 409 quando o cupom ja saiu.
 */
@Injectable()
export class PickedItemsSyncService {
  private readonly inFlight = new Set<string>()
  private isRunning = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly antenorApi: AntenorApiService,
    private readonly integrationModules: IntegrationModulesService,
    private readonly telegram: TelegramService,
  ) {}

  /** `offline`: a API nem respondeu; insistir nos outros pedidos agora seria a mesma espera. */
  async sync(orderId: string): Promise<'sent' | 'too_late' | 'failed' | 'offline' | 'skipped'> {
    if (this.inFlight.has(orderId)) return 'skipped'
    this.inFlight.add(orderId)
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          erpDav: true,
          erpItemsSync: true,
          erpItemsSyncTries: true,
          items: { select: { status: true, quantity: true, fulfilledQuantity: true, cutReason: true, addedByPicker: true, unitPrice: true, product: { select: { erpProductId: true, ean: true } } } },
        },
      })
      // Sem DAV ainda: o OrderSyncRetryScheduler cria o pedido la e a fila volta aqui.
      if (!order || order.erpItemsSync !== 'PENDING' || !order.erpDav) return 'skipped'

      const items = erpItemsPayload(order.items)
      try {
        const result = items.length > 0 ? await this.antenorApi.updatePickedItems(order.erpDav, items, await this.erpPicker(orderId)) : 'updated'
        const sent = result === 'updated'
        await this.prisma.order.update({ where: { id: orderId }, data: { erpItemsSync: sent ? 'SENT' : 'TOO_LATE' } })
        winstonLogger.info('ajuste_separacao_erp', { orderId, dav: order.erpDav, resultado: result, tentativas: order.erpItemsSyncTries + 1 })
        if (!sent) {
          this.alert(`🧾 O cupom do DAV ${order.erpDav} saiu antes de o ajuste da separação ser confirmado no caixa.\n\nO que fazer: comparar o cupom com o que foi separado (itens em falta, trocas e pesos) e acertar a diferença com o cliente, se houver.`)
        } else if (order.erpItemsSyncTries >= ALERT_AT_TRY) {
          this.alert(`✅ O ajuste do DAV ${order.erpDav} chegou ao caixa.\n\nSe o pedido já estava aberto no PDV, puxe o DAV de novo para vir com os itens certos.`)
        }
        return sent ? 'sent' : 'too_late'
      } catch (error) {
        const tries = order.erpItemsSyncTries + 1
        await this.prisma.order.update({ where: { id: orderId }, data: { erpItemsSyncTries: tries } })
        winstonLogger.warn('ajuste_separacao_erp_falhou', { orderId, dav: order.erpDav, tentativas: tries, motivo: error instanceof Error ? error.message : String(error) })
        if (tries === ALERT_AT_TRY) {
          this.alert(`⚠️ O ajuste da separação do DAV ${order.erpDav} ainda não chegou ao caixa.\n\nSe puxar agora, o PDV pode trazer o pedido original, com itens em falta e sem os pesos certos.\n\nO que fazer: esperar o aviso de que chegou ou, se tiver pressa, conferir item por item com o app de separação.\nO sistema tenta de novo a cada minuto.`)
        }
        const answered = Boolean((error as AxiosError)?.response) || (error as Error)?.name === 'OrderNotFoundInErpError'
        return answered ? 'failed' : 'offline'
      }
    } finally {
      this.inFlight.delete(orderId)
    }
  }

  /** Quem separou, se tiver codigo de vendedor. Falha aqui nunca segura o ajuste dos itens. */
  private async erpPicker(orderId: string): Promise<{ codigo: number; nome: string } | undefined> {
    try {
      const task = await this.prisma.pickingTask.findFirst({ where: { orderId }, select: { pickerPersonId: true } })
      if (!task?.pickerPersonId) return undefined
      const person = await this.prisma.pickerPerson.findUnique({ where: { id: task.pickerPersonId }, select: { name: true, erpCode: true } })
      return person?.erpCode ? { codigo: person.erpCode, nome: person.name } : undefined
    } catch {
      return undefined
    }
  }

  @Cron('30 * * * * *', { name: 'picked-items-sync' })
  async retryPending(): Promise<number> {
    if (this.isRunning || !(await this.integrationModules.isEnabled('antenorapi'))) return 0
    this.isRunning = true
    try {
      const pending = await this.prisma.order.findMany({
        where: {
          erpItemsSync: 'PENDING',
          erpDav: { not: null },
          erpItemsSyncTries: { lt: MAX_ITEMS_SYNC_TRIES },
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
        },
        select: { id: true },
        // Quem tentou menos primeiro: um pedido que sempre falha nao segura os outros.
        orderBy: [{ erpItemsSyncTries: 'asc' }, { createdAt: 'asc' }],
        take: 20,
      })
      let sent = 0
      for (const { id } of pending) {
        const result = await this.sync(id)
        if (result === 'sent') sent++
        if (result === 'offline') break
      }
      return sent
    } finally {
      this.isRunning = false
    }
  }

  private alert(text: string): void {
    this.telegram.send(text).catch(() => undefined)
  }
}
