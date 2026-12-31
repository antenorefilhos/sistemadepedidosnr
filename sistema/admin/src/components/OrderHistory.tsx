import type { AdminOrder, AdminOrderEvent } from '../services/api'
import { brl } from '../utils/orderAdjustment'
import { groupEvents } from '../utils/orderTimes'

// Historico do pedido no admin. Os registros de item vem agrupados (eram ate
// 50 linhas por pedido) e abrem sob clique.

const EVENT_LABEL: Record<string, string> = {
  'order.created': 'Pedido criado',
  'order.updated': 'Pedido atualizado',
  'order.confirmed': 'Pedido confirmado',
  'order.cancelled': 'Pedido cancelado',
  'order.completed': 'Pedido concluído',
  'order.partially_cancelled': 'Parcialmente cancelado',
  'order.refunded': 'Pedido estornado',
  'order.status_changed': 'Status atualizado',
  'order.status_updated': 'Status atualizado',
  'order.recalculated': 'Valores recalculados',
  'order.payment_pending': 'Aguardando pagamento',
  'order.payment_updated': 'Pagamento atualizado',
  'order.sent_to_cashier': 'Enviado ao caixa',
  'order.picking_task_created': 'Separação criada',
  'order.picking_assigned': 'Separador atribuído',
  'order.picking_arrival_sent': 'Equipe avisada na abertura da loja',
  'order.picking_reminder_sent': 'Lembrete de separação enviado à equipe',
  'order.picking_started': 'Separação iniciada',
  'order.picker_identified': 'Separador informado',
  'order.receipt_reviewed': 'Diferença do cupom conferida',
  'order.picking_pending': 'Aguardando separação',
  'order.picking_completed': 'Separação concluída',
  'order.picking_finished': 'Separação concluída',
  'order.conference_pending': 'Aguardando conferência',
  'order.conference_completed': 'Conferência concluída',
  'order.picking_conferenced': 'Conferência registrada',
  'order.packed': 'Pedido embalado',
  'order.packing_completed': 'Embalagem concluída',
  'order.item_picked': 'Separado',
  'order.item_cancelled': 'Cancelado',
  'order.item_missing': 'Em falta',
  'order.item_substituted': 'Substituído',
  'order.item_added_by_picker': 'Incluído',
  'order.item_reset_by_picker': 'Reaberto',
  'order.added_item_removed': 'Inclusão desfeita',
  'order.substitution_accepted': 'Cliente aceitou a troca',
  'order.substitution_suggested': 'Trocas enviadas ao cliente (WhatsApp)',
  'order.substitution_rejected': 'Cliente recusou a troca',
  'order.substitution_expired': 'Troca sem resposta: seguiu sem',
  'order.waiting_customer_substitution': 'Aguardando cliente aprovar troca',
  'order.ready_for_pickup': 'Pronto para retirada',
  'order.ready_for_delivery': 'Pronto para entrega',
  'order.out_for_delivery': 'Saiu para entrega',
  'order.delivered': 'Entregue',
  'order.delivery_failed': 'Falha na entrega',
  'order.failed_sync': 'Falha ao enviar ao ERP',
  'order.invoiced': 'Faturado no caixa',
  'order.invoiced_early': 'Passou no caixa ainda em separação',
  'order.invoice_reconciled': 'Cupom conferido',
  'order.invoice_diverged': 'Cupom conferido',
  'order.adjusted_to_receipt': 'Pedido igualado ao cupom do caixa',
  'order.cancelled_in_erp': 'Cancelado no caixa',
  'order.status_restored': 'Etapa corrigida',
  'order.taken_by_driver': 'Entregador pegou o pedido',
  'order.delivery_retry': 'Nova tentativa de entrega',
}

// Linha de detalhe de cada registro, a partir do que o proprio evento gravou.
function eventDetail(ev: { type: string; payload?: unknown }): string | null {
  const p = (ev.payload || {}) as Record<string, unknown>
  if (typeof p.reason === 'string' && p.reason) return p.reason
  if (ev.type === 'order.picking_started' && typeof p.pickerName === 'string') return `Separador: ${p.pickerName}`
  if (ev.type === 'order.picker_identified') return [p.previousPickerName, p.pickerName].filter(Boolean).join(' → ') || null
  if (ev.type === 'order.receipt_reviewed') return p.receiptTotal == null ? 'Conferência desfeita' : null
  if (ev.type === 'order.invoiced') {
    // hrRegistro vem do PDV em hora local, gravada com "Z": le o texto, nao converte.
    const hr = typeof p.hrRegistro === 'string' ? p.hrRegistro : ''
    const quando = hr.length >= 16 ? `registrado em ${hr.slice(8, 10)}/${hr.slice(5, 7)} às ${hr.slice(11, 16)}` : /^\d{2}:\d{2}/.test(hr) ? `às ${hr.slice(0, 5)}` : ''
    return [p.nrCupom ? `Cupom ${p.nrCupom}` : '', quando].filter(Boolean).join(' · ') || null
  }
  if (ev.type === 'order.adjusted_to_receipt') {
    const antes = Number(p.totalAnterior)
    const agora = Number(p.total)
    return [p.nrCupom ? `Cupom ${p.nrCupom}` : '', Number.isFinite(antes) && Number.isFinite(agora) ? `de ${brl(antes)} para ${brl(agora)}` : ''].filter(Boolean).join(' · ') || null
  }
  if (ev.type === 'order.cancelled_in_erp' && typeof p.motivo === 'string') return p.motivo
  if (ev.type === 'order.substitution_suggested' && Array.isArray(p.suggestions)) {
    const nomes = (p.suggestions as Array<{ productName?: string }>).map((s) => s.productName).filter(Boolean)
    const total = Number(p.totalWith)
    return [nomes.join(', '), Number.isFinite(total) ? `com as trocas ${brl(total)}` : ''].filter(Boolean).join(' · ') || null
  }
  if (ev.type === 'order.substitution_accepted' && typeof p.substituteProductName === 'string') {
    return `${p.sourceProductName || 'item'} → ${p.substituteProductName}`
  }
  return null
}

const ACTOR_LABEL: Record<string, string> = { SYSTEM: 'sistema', ADMIN: 'admin', PICKER: 'separador', DRIVER: 'entregador', CUSTOMER: 'cliente' }

const time = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const who = (ev: AdminOrderEvent) => ev.actorName || ACTOR_LABEL[ev.actorType] || ev.actorType
const product = (ev: AdminOrderEvent) => (typeof ev.payload?.productName === 'string' ? ev.payload.productName : 'Item')

const ITEM_COUNT: Array<[string, string, string]> = [
  ['order.item_picked', 'separado', 'separados'],
  ['order.item_missing', 'em falta', 'em falta'],
  ['order.item_substituted', 'trocado', 'trocados'],
  ['order.item_added_by_picker', 'incluído', 'incluídos'],
  ['order.item_reset_by_picker', 'reaberto', 'reabertos'],
]
function itemsSummary(events: AdminOrderEvent[]) {
  const parts = ITEM_COUNT.map(([type, one, many]) => {
    const n = events.filter((e) => e.type === type).length
    return n ? `${n} ${n === 1 ? one : many}` : ''
  }).filter(Boolean)
  return parts.join(', ') || `${events.length} registros`
}

export function OrderHistory({ order }: { order: AdminOrder }) {
  const groups = groupEvents(order.events || []).reverse()
  if (!groups.length) return <p className="text-sm text-gray-400">Sem registros.</p>
  return (
    <ol className="space-y-2.5">
      {groups.map(({ item, events }) => {
        const ev = events[0]
        const checked = ev.type === 'order.invoice_reconciled' || ev.type === 'order.invoice_diverged'
        // A conferencia e refeita com o pedido de agora: o registro antigo comparava com o pedido do site.
        const detail = checked ? (order.receipt ? (order.receipt.temDivergencia ? 'Diferente do que foi separado' : 'Igual ao que foi separado') : null) : eventDetail(ev)
        return (
          <li key={ev.id} className="flex gap-3 text-sm">
            <span className="w-20 shrink-0 pt-0.5 text-xs tabular-nums text-gray-500">{time(ev.createdAt)}</span>
            {item ? (
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer text-gray-800">
                  Itens: {itemsSummary(events)} <span className="text-gray-500">· {who(ev)}</span>
                </summary>
                <ul className="mt-1.5 space-y-1 border-l border-black/[0.08] pl-3 text-xs text-gray-600">
                  {events.map((e) => (
                    <li key={e.id}>
                      <span className="tabular-nums text-gray-500">{new Date(e.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span> {EVENT_LABEL[e.type] || 'Registro'}: {product(e)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <span className="min-w-0 text-gray-800" title={EVENT_LABEL[ev.type] ? undefined : ev.type}>
                {EVENT_LABEL[ev.type] || 'Registro do sistema'}
                <span className="text-gray-500"> · {who(ev)}</span>
                {detail && <span className="block text-xs text-gray-500">{detail}</span>}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
