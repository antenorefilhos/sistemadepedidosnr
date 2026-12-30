import { AlertCircle, Check, Clock } from 'lucide-react'
import type { AdminOrder } from '../services/api'
import { brl } from '../utils/orderAdjustment'
import { attentionSummary, explainLine, lineAmount, receiptLines } from '../utils/receiptReview'
import { orderStages, timeSummary } from '../utils/orderTimes'

// Paineis do pedido no admin (30/12/2026): quanto tempo levou, etapa por etapa,
// e o cupom do caixa contra o que foi separado.

const clock = (iso: string, base: string) => {
  const d = new Date(iso)
  const hour = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(base).toDateString() ? hour : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hour}`
}

export function OrderStages({ order }: { order: AdminOrder }) {
  const stages = orderStages(order)
  const summary = timeSummary(order)
  return (
    <section aria-label="Andamento do pedido" className="rounded-2xl border border-black/[0.06] bg-white p-4 sm:p-5">
      {summary && (
        <p className="mb-4 flex items-start gap-2 text-sm text-gray-600">
          <Clock size={18} className="mt-0.5 shrink-0 text-gray-500" />
          <span><span className="text-base font-semibold text-gray-900">{summary.main}</span>{summary.detail && <span className="block sm:ml-2 sm:inline">{summary.detail}</span>}</span>
        </p>
      )}
      <ol className="flex flex-col sm:flex-row">
        {stages.map((s, i) => (
          <li key={s.key} className="relative flex flex-1 gap-3 pb-4 last:pb-0 sm:block sm:pb-0 sm:pr-3">
            {i < stages.length - 1 && <span aria-hidden="true" className={`absolute left-[9px] top-5 h-[calc(100%-20px)] w-0.5 sm:left-5 sm:top-[9px] sm:h-0.5 sm:w-[calc(100%-20px)] ${stages[i + 1].at ? 'bg-emerald-600' : 'bg-gray-200'}`} />}
            <span className={`relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${s.at ? 'bg-emerald-600 text-white' : s.current ? 'border-2 border-blue-600 bg-white' : 'border-2 border-gray-200 bg-white'}`}>
              {s.at && <Check size={12} strokeWidth={3} />}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 sm:mt-2 sm:block">
              <span className={`text-sm sm:block ${s.at ? 'text-gray-900' : 'text-gray-500'}`}>{s.label}</span>
              <span className="text-sm tabular-nums text-gray-600 sm:block">{s.at ? clock(s.at, order.createdAt) : s.current && order.status !== 'CANCELLED' ? 'aguardando' : ''}</span>
              {s.took && <span className="w-full text-xs text-gray-500 sm:block">{s.took}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

const day = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Uma linha no topo com o que saiu do combinado; some quando nao ha nada. */
export function OrderAttention({ order, busy, onReview }: { order: AdminOrder; busy: boolean; onReview: () => void }) {
  const parts = attentionSummary(order)
  if (!parts.length) return null
  const open = Boolean(order.receipt?.temDivergencia && !order.receiptReview)
  const text = parts.join(', ')
  return (
    <section aria-label="Resumo do pedido" className={`flex flex-col gap-2 rounded-2xl border p-4 text-sm sm:flex-row sm:items-center ${open ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-black/[0.06] bg-white text-gray-700'}`}>
      <p className="flex min-w-0 flex-1 items-start gap-2">
        {open && <AlertCircle size={16} className="mt-0.5 shrink-0" />}
        <span>{text.charAt(0).toUpperCase() + text.slice(1)}.</span>
      </p>
      {open && (
        <button type="button" disabled={busy} onClick={onReview} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-sm font-medium text-gray-900 ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-50">
          <Check size={15} /> Conferido
        </button>
      )}
    </section>
  )
}

export function OrderReceipt({ order, busy, onUndoReview }: { order: AdminOrder; busy: boolean; onUndoReview: () => void }) {
  const r = order.receipt
  if (!r) {
    if (order.times?.invoicedAt) return <p className="mt-3 border-t border-black/[0.06] pt-3 text-xs text-gray-500">Cupom emitido. A conferência com o caixa sai em alguns minutos.</p>
    if (order.erpItemsSync === 'PENDING') return <p className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"><AlertCircle size={14} className="mt-px shrink-0" /> O ajuste da separação ainda não chegou ao caixa. Espere antes de cobrar.</p>
    return null
  }
  const lines = receiptLines(r.itens)
  const review = r.temDivergencia ? order.receiptReview : null
  const equal = Math.abs(r.diferenca) < 0.01
  return (
    <div className={`mt-3 rounded-xl p-3 text-sm ${review ? 'bg-gray-50 text-gray-700' : r.temDivergencia ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-medium">Cupom do caixa</span>
        <span className="font-semibold tabular-nums">{brl(r.totalFaturado)}</span>
      </p>
      <p className="mt-0.5 text-xs">
        {!r.temDivergencia
          ? `Confere com o que foi separado${equal ? '' : ' (diferença de centavos da balança)'}`
          : equal
            ? 'Mesmo valor, com itens diferentes dos separados'
            : `${brl(Math.abs(r.diferenca))} a ${r.diferenca > 0 ? 'mais' : 'menos'} que o separado`}
        {order.delivery > 0 && ' · frete cobrado à parte'}
      </p>
      {r.temDivergencia && (
        <ul className={`mt-2 space-y-1.5 border-t pt-2 text-xs ${review ? 'border-black/[0.06]' : 'border-amber-200'}`}>
          {lines.map((line, k) => {
            const { title, detail } = explainLine(line)
            return (
              <li key={k} className="flex justify-between gap-3">
                <span className="min-w-0">{title}<span className="block opacity-80">{detail}</span></span>
                <span className="shrink-0 tabular-nums">{lineAmount(line)}</span>
              </li>
            )
          })}
          {!lines.length && <li>Os itens batem. A diferença foi dada direto no total do caixa.</li>}
        </ul>
      )}
      {r.pagamento?.numeroCupom && <p className="mt-2 text-xs opacity-80">Cupom {r.pagamento.numeroCupom}{r.pagamento.caixaPDV ? ` · caixa ${r.pagamento.caixaPDV}` : ''}</p>}
      {review && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 border-t border-black/[0.06] pt-2 text-xs">
          <Check size={13} className="text-emerald-700" /> Conferido{review.by ? ` por ${review.by}` : ''} em {day(review.at)}
          <button type="button" disabled={busy} onClick={onUndoReview} className="py-1 font-medium text-gray-900 underline underline-offset-2 disabled:opacity-50">Desfazer</button>
        </p>
      )}
    </div>
  )
}
