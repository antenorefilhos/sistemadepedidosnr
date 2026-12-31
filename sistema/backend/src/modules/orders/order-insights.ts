import { BEFORE_CASHIER, INVOICED_EARLY } from '../../common/cashier-status'
import { itemSeparado, reconcileInvoicedItems, Reconciliacao } from '../../common/order-reconciliation'

// O que a tela do pedido no admin mostra a partir dos eventos ja gravados
// (30/12/2026): quando cada etapa aconteceu e se o cupom bate com a separacao.

type Evento = { type: string; createdAt: Date; payload?: unknown }

/** Evento que marca cada etapa. O envio ao caixa vale o ultimo: a separacao pode ser reaberta. */
export const MILESTONE_EVENTS = {
  'order.picking_started': 'pickingStartedAt',
  'order.sent_to_cashier': 'sentToCashierAt',
  'order.invoiced': 'invoicedAt',
  'order.out_for_delivery': 'outForDeliveryAt',
  'order.delivered': 'deliveredAt',
  'order.completed': 'completedAt',
} as const
type MilestoneKey = (typeof MILESTONE_EVENTS)[keyof typeof MILESTONE_EVENTS]
export type OrderMilestones = Partial<Record<MilestoneKey, Date>>

const KEEP_FIRST: MilestoneKey[] = ['pickingStartedAt', 'invoicedAt']

/** `events` em ordem de criacao. */
export function orderMilestones(events: Evento[]): OrderMilestones {
  const out: OrderMilestones = {}
  for (const e of events) {
    const key = MILESTONE_EVENTS[e.type as keyof typeof MILESTONE_EVENTS]
    if (!key || (out[key] && KEEP_FIRST.includes(key))) continue
    out[key] = e.createdAt
  }
  return out
}

/**
 * Nome de quem separou em cada registro do app de separacao (id do evento ->
 * nome). A conta e uma so para a equipe; vale a ultima pessoa que se identificou.
 */
export function pickerNames(events: Array<Evento & { id: string; actorType: string }>): Map<string, string> {
  const out = new Map<string, string>()
  let current: string | null = null
  for (const e of events) {
    if (e.type === 'order.picking_started' || e.type === 'order.picker_identified') {
      const name = (e.payload as { pickerName?: unknown } | null)?.pickerName
      if (typeof name === 'string' && name) current = name
    }
    if (current && e.actorType === 'PICKER') out.set(e.id, current)
  }
  return out
}

/** Cupom que saiu no caixa com o pedido ainda em separacao; some quando ele sai dela. */
export function earlyReceipt(status: string, events: Evento[]): { at: Date; number: number | null; value: number | null } | null {
  if (!BEFORE_CASHIER.includes(status)) return null
  const e = events.find((x) => x.type === INVOICED_EARLY)
  if (!e) return null
  const p = (e.payload || {}) as { nrCupom?: number | null; valorCupom?: number | null }
  return { at: e.createdAt, number: p.nrCupom ?? null, value: p.valorCupom ?? null }
}

export const RECEIPT_REVIEWED = 'order.receipt_reviewed'
type Conferencia = { receiptTotal?: number | null; orderTotal?: number | null }

/**
 * A diferenca do cupom ja foi conferida por alguem? So vale para os valores que
 * a pessoa viu: se o cupom ou o pedido mudar depois, o aviso volta.
 */
export function receiptReviewHolds(payload: unknown, receiptTotal: number | null | undefined, orderTotal: number): boolean {
  const seen = (payload || {}) as Conferencia
  const same = (a?: number | null, b?: number | null) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.005
  return same(seen.receiptTotal, receiptTotal) && same(seen.orderTotal, orderTotal)
}

type Pagamento = { valorCupom?: number | null; valorTroco?: number | null; numeroCupom?: number | null; caixaPDV?: number | null; chaveNFCe?: string | null; meios?: Array<{ descricao: string; valor: number; troco: number }> }
type LinhaGravada = { situacao?: string; erpProductId?: number | null; ean?: string | null; nome?: string; qtdFaturada?: number | null; valorFaturado?: number }

export type ReceiptCheck = Reconciliacao & { checkedAt: Date; pagamento: Pagamento | null }

/**
 * Cupom contra o pedido de AGORA. Refaz a conta com as linhas do cupom gravadas
 * no evento, em vez de repetir o resultado da epoca: os pedidos conferidos ate
 * 30/12/2026 tinham sido comparados com o pedido do site.
 */
export function receiptCheck(items: Parameters<typeof itemSeparado>[0][], events: Evento[], desconto = 0): ReceiptCheck | null {
  const last = events.filter((e) => e.type === 'order.invoice_reconciled' || e.type === 'order.invoice_diverged').at(-1)
  if (!last) return null
  const payload = (last.payload || {}) as { itens?: LinhaGravada[]; pagamento?: Pagamento | null }
  if (!Array.isArray(payload.itens)) return null
  const linhas = payload.itens
    .filter((i) => Number(i.qtdFaturada) > 0 || i.situacao === 'CANCELADO_NO_CAIXA')
    .map((i) => ({ cdProduto: i.erpProductId, ean: i.ean, descricao: i.nome, qtdFaturada: Number(i.qtdFaturada), vlTotal: Number(i.valorFaturado) || 0, canceladoNoCaixa: i.situacao === 'CANCELADO_NO_CAIXA' }))
  return { ...reconcileInvoicedItems(items.map(itemSeparado), linhas, { valorCupom: payload.pagamento?.valorCupom, desconto }), checkedAt: last.createdAt, pagamento: payload.pagamento ?? null }
}
