import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, Check, ChevronDown, Pencil, X } from 'lucide-react'
import { getApiErrorMessage, pickerCommissionAPI, type CommissionReport } from '../services/api'
import { brl } from '../utils/orderAdjustment'

const FIRST_MONTH = '2026-12'
const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
/** "0,5" ou "0.5" -> 0.5; vazio ou invalido -> null. */
const parsePct = (text: string) => {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 100) / 100 : null
}
const thisMonth = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
const day = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Comissao de quem separa: percentual sobre o cupom, sem frete (JON-290). */
export function PickerCommission({ peopleKey, onOpenOrder }: { peopleKey: string; onOpenOrder: (orderId: string) => void }) {
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<CommissionReport | null>(null)
  const [editing, setEditing] = useState<{ personId?: string; value: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await pickerCommissionAPI.report(month)
    setData(res.data)
  }, [month])
  useEffect(() => {
    load().catch((e) => setError(getApiErrorMessage(e, 'Não foi possível carregar a comissão.')))
  }, [load, peopleKey])

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
      await load()
      setEditing(null)
    } catch (e) {
      setError(getApiErrorMessage(e, 'Não foi possível salvar.'))
    } finally {
      setBusy(false)
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    const value = parsePct(editing?.value || '')
    if (value === null) return setError('Escreva um percentual de 0 a 100, por exemplo 0,5.')
    run(() => pickerCommissionAPI.setPercent(value, editing?.personId))
  }
  const toggle = () => {
    if (!data) return
    const text = data.enabled
      ? 'Desligar a comissão? Os próximos pedidos deixam de contar, e o percentual no Solidcon volta para 0%. O que já contou continua aqui.'
      : 'Ligar a comissão? Contam os pedidos passados no caixa a partir de agora. O percentual de cada pessoa também vai para o cadastro de vendedor no Solidcon.'
    if (window.confirm(text)) run(() => pickerCommissionAPI.setEnabled(!data.enabled))
  }

  const icon = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40'
  const form = (label: string, place = '') => (
    <form onSubmit={save} className={`flex items-center gap-1 ${place}`}>
      <input autoFocus value={editing?.value || ''} onChange={(e) => setEditing({ ...editing, value: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} inputMode="decimal" maxLength={6} aria-label={label} className="h-10 w-20 rounded-xl border border-black/[0.08] bg-white px-3 text-right text-sm tabular-nums text-gray-900 outline-none focus:border-gray-400" />
      <span className="text-sm text-gray-600">%</span>
      <button type="submit" disabled={busy} aria-label="Salvar percentual" className={icon}><Check size={16} /></button>
      <button type="button" onClick={() => setEditing(null)} aria-label="Desistir" className={icon}><X size={16} /></button>
    </form>
  )

  if (!data) return error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : <div className="h-24 animate-pulse rounded-xl bg-gray-50" />
  const rows = data.people.filter((p) => p.active || p.orders > 0)
  const pending = data.people.filter((p) => p.erpPending)
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <button type="button" role="switch" aria-checked={data.enabled} disabled={busy} onClick={toggle} className="flex min-h-10 items-center gap-2.5 text-sm text-gray-900 disabled:opacity-50">
          <span className={`flex h-6 w-10 items-center rounded-full p-0.5 transition-colors ${data.enabled ? 'bg-emerald-600' : 'bg-gray-300'}`}>
            <span className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${data.enabled ? 'translate-x-4' : ''}`} />
          </span>
          {data.enabled ? 'Comissão ligada' : 'Comissão desligada'}
        </button>
        <label className="flex items-center gap-2 text-sm text-gray-600 sm:ml-auto">
          Mês
          <input type="month" value={month} min={FIRST_MONTH} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-10 rounded-xl border border-black/[0.08] bg-white px-3 text-sm text-gray-900" />
        </label>
      </div>
      <p className="mb-3 text-sm text-gray-600">
        Percentual sobre o valor do cupom, sem o frete. {data.since ? `Conta os pedidos passados no caixa desde ${day(data.since)}.` : 'Nada está contando agora: a comissão vale a partir do momento em que você ligar.'}
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
      {pending.length > 0 && (
        <p className="mb-3 text-sm text-amber-800">O percentual de {pending.map((p) => p.name).join(', ')} ainda não chegou ao Solidcon. O sistema tenta de novo sozinho; a conta daqui não muda.</p>
      )}

      <ul className="divide-y divide-black/[0.05] border-y border-black/[0.05]">
        {rows.map((p) => (
          <li key={p.personId}>
            <div className="flex flex-wrap items-center gap-x-3 py-1.5">
              <button type="button" disabled={!p.orders} onClick={() => setOpen(open === p.personId ? null : p.personId)} aria-expanded={open === p.personId} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-gray-900">{p.name}{!p.exists && <span className="text-gray-500"> (apagado)</span>}</span>
                  <span className="block text-xs tabular-nums text-gray-600">{p.orders ? `${p.orders} ${p.orders === 1 ? 'pedido' : 'pedidos'} · ${brl(p.sales)}` : 'nenhum pedido no mês'}</span>
                </span>
                {p.orders > 0 && <ChevronDown size={15} className={`shrink-0 text-gray-400 transition-transform ${open === p.personId ? 'rotate-180' : ''}`} />}
              </button>
              {editing && editing.personId === p.personId ? form(`Percentual de ${p.name}`, 'order-last basis-full justify-end sm:order-none sm:basis-auto') : (
                <button type="button" disabled={busy || !p.exists} onClick={() => setEditing({ personId: p.personId, value: String(p.percent).replace('.', ',') })} aria-label={`Mudar percentual de ${p.name}`} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm tabular-nums text-gray-700 hover:bg-gray-100 disabled:opacity-50">
                  {pct(p.percent)} <Pencil size={13} className="text-gray-500" />
                </button>
              )}
              <span className={`w-20 text-right text-sm tabular-nums ${p.commission ? 'font-medium text-gray-900' : 'text-gray-500'}`}>{brl(p.commission)}</span>
            </div>
            {open === p.personId && (
              <div className="mb-3 rounded-xl bg-gray-50 p-3">
                {p.lines.length > 1 && (
                  <p className="mb-2 text-xs tabular-nums text-gray-600">{p.lines.map((l) => `${pct(l.percent)} sobre ${brl(l.sales)} = ${brl(l.commission)}`).join(' · ')}</p>
                )}
                <ul className="max-h-72 overflow-y-auto">
                  {p.items.map((i) => (
                    <li key={i.orderId}>
                      <button type="button" onClick={() => onOpenOrder(i.orderId)} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-1 text-left text-xs tabular-nums text-gray-700 hover:bg-gray-100">
                        <span className="shrink-0 text-gray-900">DAV {i.dav || '—'}</span>
                        <span className="flex-1 whitespace-nowrap">{day(i.at)}</span>
                        <span>{pct(i.percent)}</span>
                        <span className="min-w-16 whitespace-nowrap text-right">{brl(i.value)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {editing && !editing.personId ? form('Percentual de todos') : (
          <button type="button" disabled={busy} onClick={() => setEditing({ value: String(data.defaultPercent).replace('.', ',') })} className="h-10 rounded-xl border border-black/[0.08] px-3 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50">
            Mudar o percentual de todos
          </button>
        )}
        <p className="ml-auto text-sm text-gray-600">
          {data.totals.orders} {data.totals.orders === 1 ? 'pedido' : 'pedidos'} · {brl(data.totals.sales)} · <span className="font-semibold tabular-nums text-gray-900">{brl(data.totals.commission)}</span>
        </p>
      </div>
      <p className="mt-2 text-xs text-gray-500">O percentual novo vale daqui para a frente. O que já passou no caixa mantém o antigo.</p>

      {data.unnamed.length > 0 && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-start gap-2"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {data.unnamed.length === 1 ? '1 pedido está sem o nome de quem separou e ficou fora da conta.' : `${data.unnamed.length} pedidos estão sem o nome de quem separou e ficaram fora da conta.`} Abra e informe em "Corrigir pagamento, separador ou etapa".</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {data.unnamed.slice(0, 20).map((i) => (
              <button key={i.orderId} type="button" onClick={() => onOpenOrder(i.orderId)} className="h-9 rounded-lg bg-white px-3 text-xs tabular-nums text-gray-900 ring-1 ring-black/10">DAV {i.dav || '—'}</button>
            ))}
          </div>
        </div>
      )}
      {data.waitingReceipt > 0 && <p className="mt-2 text-xs text-gray-500">{data.waitingReceipt} {data.waitingReceipt === 1 ? 'pedido aguarda' : 'pedidos aguardam'} o valor do cupom e {data.waitingReceipt === 1 ? 'entra' : 'entram'} em alguns minutos.</p>}
    </div>
  )
}
