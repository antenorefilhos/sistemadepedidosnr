import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, ChevronRight, Copy, ExternalLink, ImageOff, MessageCircle, Pencil, Printer, RefreshCw, Search } from 'lucide-react'
import { escapeHtml } from '@/lib/utils'
import { OrderHistory } from '../../components/OrderHistory'
import { OrderAttention, OrderReceipt, OrderStages } from '../../components/OrderPanels'
import { WorkspaceDialog } from '../../components/WorkspaceDialog'
import { adjustmentBreakdown, isWeighed, itemChange, signedBrl, type ChangeKind } from '../../utils/orderAdjustment'
import { duration, medianReady, timeSummary } from '../../utils/orderTimes'
import { fraudAPI, getApiErrorMessage, ordersAPI, pickerPeopleAPI, resolveApiUrl, type AdminOrder, type AdminOrderItem, type AdminOrderSummary, type PdvReceipt, type PickerPerson } from '../../services/api'

// Sob demanda: Produtos ja importa o OrderDetail daqui.
const ProductEditor = lazy(() => import('./ProductsSection').then((m) => ({ default: m.ProductEditor })))

// Pedidos (refeito em 29/09/2026 com o Jonathan). Sobrio: lista por abas,
// detalhe com o que a loja usa (DAV, agendamento, preferencia de troca) e
// acoes conforme o momento do pedido -- sem seletor livre de status, que
// deixava levar um pedido cancelado a "Concluido" com um clique.

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Novo',
  PAYMENT_PENDING: 'Aguardando pagamento',
  CONFIRMED: 'Confirmado',
  PICKING_PENDING: 'Aguardando separação',
  PICKING: 'Em separação',
  WAITING_CUSTOMER_SUBSTITUTION: 'Aguardando cliente (troca)',
  CONFERENCE_PENDING: 'Aguardando conferência',
  PACKING: 'Embalando',
  READY_FOR_CHECKOUT: 'No caixa',
  READY_FOR_PICKUP: 'Pronto para retirada',
  READY_FOR_DELIVERY: 'Pronto para entrega',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Entregue',
  COMPLETED: 'Concluído',
  PARTIALLY_CANCELLED: 'Parcialmente cancelado',
  CANCELLED: 'Cancelado',
  REFUNDED: 'Estornado',
  FAILED_SYNC: 'Falha ao enviar ao ERP',
}
const ALL_STATUSES = Object.keys(STATUS_LABEL)
const DONE = ['DELIVERED', 'COMPLETED', 'PARTIALLY_CANCELLED']
const CANCELLED = ['CANCELLED', 'REFUNDED']
const PAST_CHECKOUT = ['READY_FOR_PICKUP', 'READY_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'COMPLETED']

// Minutos na mesma etapa ate contar como atrasado (mesma regra da Visao geral).
const LATE_AFTER: Record<string, number> = {
  PENDING: 15, PAYMENT_PENDING: 15, CONFIRMED: 15, PICKING_PENDING: 15, PICKING: 45,
  WAITING_CUSTOMER_SUBSTITUTION: 10, CONFERENCE_PENDING: 20, PACKING: 20, READY_FOR_CHECKOUT: 60,
  READY_FOR_PICKUP: 120, READY_FOR_DELIVERY: 60, OUT_FOR_DELIVERY: 120, FAILED_SYNC: 0,
}

// Notas automaticas do app de separacao. A quantidade corrigida ja aparece na
// linha do item (pedido x separado); as antigas vinham sem acento e com ponto.
// Desde 08/10/2026 a forma de separar e o item incluido tem campo proprio.
function pickerNote(note?: string | null): string | null {
  const n = String(note || '').trim()
  if (!n || /^Quantidade corrigida:/.test(n)) return null
  if (n === 'Marcacao manual' || n === 'Marcação manual') return null
  if (n.includes('Incluido durante separacao')) return null
  return `Separador: ${n}`
}

const PICK_METHOD: Record<string, string> = {
  CAMERA: 'código lido pela câmera',
  TYPED: 'EAN digitado',
  MANUAL: 'marcado sem ler o código',
  BARCODE: 'código lido',
}

/** O que saiu do combinado primeiro; depois o que falta separar e o que foi separado. */
function groupItems(items: AdminOrderItem[]) {
  const groups = [
    { label: 'Em falta', warn: true, items: [] as AdminOrderItem[] },
    { label: 'Trocas', warn: false, items: [] as AdminOrderItem[] },
    { label: 'Incluídos depois do pedido', warn: false, items: [] as AdminOrderItem[] },
    { label: 'A separar', warn: false, items: [] as AdminOrderItem[] },
    { label: 'Separados', warn: false, items: [] as AdminOrderItem[] },
  ]
  const index: Record<ChangeKind, number> = { missing: 0, substitution: 1, added: 2, pending: 3, same: 4, weight: 4, quantity: 4 }
  for (const item of items) groups[index[itemChange(item, items).kind]].items.push(item)
  return groups.filter((g) => g.items.length)
}

function ItemPhoto({ ean, version }: { ean?: string | null; version?: number }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-black/[0.06] bg-white">
      {ean && !broken ? (
        <img src={resolveApiUrl(`/thumbs/products/${ean}.webp?v=3${version ? `-${version}` : ''}`)} alt="" loading="lazy" className="h-full w-full object-contain" onError={() => setBroken(true)} />
      ) : (
        <ImageOff size={14} className="text-gray-300" />
      )}
    </span>
  )
}
const PAYMENT_METHOD: Record<string, string> = { CASH: 'Dinheiro', PIX: 'PIX', CARD: 'Cartão na entrega', CREDIT_CARD: 'Crédito', DEBIT_CARD: 'Débito', VOUCHER: 'Vale-alimentação' }
const PAYMENT_STATUS: Record<string, string> = { UNPAID: 'Não pago', PENDING: 'Pendente', PAID: 'Pago', FAILED: 'Falhou', REFUNDED: 'Estornado' }

type Tab = 'active' | 'scheduled' | 'done' | 'cancelled' | 'all'
const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'active', label: 'Em andamento' },
  { key: 'scheduled', label: 'Agendados' },
  { key: 'done', label: 'Concluídos' },
  { key: 'cancelled', label: 'Cancelados' },
  { key: 'all', label: 'Todos' },
]

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Por que o frete saiu de graca (gravado no pedido); vazio em pedido antigo sem o motivo. */
function freeShippingNote(snapshot: AdminOrder['deliverySnapshot']): string {
  if (snapshot?.freeShippingReason === 'FIRST_ORDER') return 'Frete grátis: primeiro pedido do cliente'
  if (snapshot?.freeShippingReason === 'EARNED') {
    return snapshot.freeAbove ? `Frete grátis: o pedido atingiu o valor mínimo (${brl(snapshot.freeAbove)})` : 'Frete grátis: o pedido atingiu o valor mínimo'
  }
  return ''
}
const code = (id: string) => id.slice(-8).toUpperCase()
const firstName = (name?: string | null) => String(name || '').trim().split(/\s+/)[0] || ''
const num = (v?: number | string | null) => (v === null || v === undefined || v === '' ? undefined : Number(v))
const qty = (v?: number | string | null) => {
  const n = num(v)
  return n === undefined || Number.isNaN(n) ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
}
const minutesSince = (iso?: string | null) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : 0)
function whenLabel(o: { createdAt: string; scheduledFor?: string | null }) {
  if (o.scheduledFor && new Date(o.scheduledFor).getTime() > Date.now()) {
    const d = new Date(o.scheduledFor)
    const today = new Date()
    const tomorrow = new Date(Date.now() + 86400000)
    const day = d.toDateString() === today.toDateString() ? 'hoje' : d.toDateString() === tomorrow.toDateString() ? 'amanhã' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
    return `agendado ${day} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  }
  return `há ${duration(minutesSince(o.createdAt))}`
}
const isScheduledAhead = (o: { scheduledFor?: string | null }) => !!o.scheduledFor && new Date(o.scheduledFor).getTime() - Date.now() > 60 * 60000
function isLate(o: AdminOrderSummary) {
  if (CANCELLED.includes(o.status) || DONE.includes(o.status) || isScheduledAhead(o)) return false
  const limit = LATE_AFTER[o.status]
  return limit !== undefined && minutesSince(o.updatedAt) >= limit
}
const shortDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
/** Quanto o caixa cobrou a mais ou a menos que o pedido (o frete nao entra no cupom); some depois de conferido. */
function receiptDiff(o: AdminOrderSummary) {
  if (o.receiptTotal == null || o.receiptReviewed) return 0
  const diff = Math.round((o.receiptTotal + Number(o.delivery || 0) - o.total) * 100) / 100
  return Math.abs(diff) > 0.1 ? diff : 0
}

/** Cor da etapa: andando, atrasado, pronto ou cancelado. */
function StatusPill({ status, late }: { status: string; late?: boolean }) {
  const tone = CANCELLED.includes(status)
    ? 'bg-gray-100 text-gray-600'
    : late || status === 'FAILED_SYNC'
      ? 'bg-amber-50 text-amber-900'
      : DONE.includes(status)
        ? 'bg-emerald-50 text-emerald-800'
        : 'bg-blue-50 text-blue-800'
  return <span className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}>{STATUS_LABEL[status] || status}</span>
}

function changeFor(notes?: string | null) {
  const m = String(notes || '').match(/Troco\s+para:\s*([0-9]+(?:[.,][0-9]{1,2})?)/i)
  return m ? Number(m[1].replace('.', '').replace(',', '.')) : null
}
function whatsappUrl(phone: string | null | undefined, text: string) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return ''
  return `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}?text=${encodeURIComponent(text)}`
}
function whatsappText(o: AdminOrder) {
  const ref = `#${code(o.id)}${o.erpDav ? ` (DAV ${o.erpDav})` : ''}`
  const base = `Olá, ${firstName(o.customer?.name)}! Aqui é da Antenor & Filhos, sobre o seu pedido ${ref}.`
  const extra: Record<string, string> = {
    WAITING_CUSTOMER_SUBSTITUTION: ' Um item está em falta e precisamos saber se podemos substituir.',
    READY_FOR_PICKUP: ' Ele já está pronto para retirada.',
    OUT_FOR_DELIVERY: ' Ele saiu para entrega e chega em breve.',
  }
  return base + (extra[o.status] || '')
}

function printOrder(o: AdminOrder) {
  const a = o.addressSnapshot
  const addr = a
    ? `${escapeHtml(a.street || '')}${a.number ? ', ' + escapeHtml(a.number) : ''}${a.complement ? ' - ' + escapeHtml(a.complement) : ''}<br>${escapeHtml([a.neighborhood, a.city].filter(Boolean).join(' - '))}${a.reference ? '<br>Ref: ' + escapeHtml(a.reference) : ''}`
    : 'Retirada na loja'
  const rows = (o.items || [])
    .map((i) => `<tr><td>${escapeHtml(i.product?.name || i.productId)}</td><td>${qty(i.requestedQuantity ?? i.quantity)}</td><td>${qty(i.fulfilledQuantity)}</td><td>${i.substitutionPolicy === 'DENY' ? 'Não trocar' : 'Pode trocar'}</td><td>${brl(num(i.finalSubtotal) ?? i.subtotal)}</td></tr>`)
    .join('')
  const troco = changeFor(o.notes)
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pedido #${code(o.id)}</title><style>body{font-family:Arial,sans-serif;padding:16px;font-size:12px;color:#222}h1{font-size:18px;margin:0}h2{font-size:13px;margin:14px 0 4px;border-bottom:1px solid #ccc}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:4px 6px;text-align:left}th{background:#f4f4f4}.dav{font-size:22px;font-weight:bold}.meta span{margin-right:16px}</style></head><body>
<h1>Pedido #${code(o.id)}</h1>${o.erpDav ? `<div class="dav">DAV ${escapeHtml(o.erpDav)}</div>` : ''}
<p class="meta"><span><b>Cliente:</b> ${escapeHtml(o.customer?.name || '-')}</span><span><b>WhatsApp:</b> ${escapeHtml(o.customer?.whatsapp || '-')}</span><span><b>Feito em:</b> ${new Date(o.createdAt).toLocaleString('pt-BR')}</span>${o.scheduledFor ? `<span><b>Agendado:</b> ${new Date(o.scheduledFor).toLocaleString('pt-BR')}</span>` : ''}</p>
<h2>${o.fulfillmentType === 'PICKUP' ? 'Retirada' : 'Entrega'}</h2><p>${addr}</p>
${o.notes ? `<h2>Observações</h2><p>${escapeHtml(o.notes)}</p>` : ''}
<h2>Itens</h2><table><thead><tr><th>Produto</th><th>Pedido</th><th>Separado</th><th>Troca</th><th>Valor</th></tr></thead><tbody>${rows}</tbody></table>
<p style="text-align:right;margin-top:8px">Subtotal ${brl(o.subtotal)}${o.discount > 0 ? ` · Desconto -${brl(o.discount)}` : ''}${o.delivery > 0 ? ` · Frete ${brl(o.delivery)}` : ''} · <b>Total ${brl(o.total)}</b></p>
<p><b>Pagamento:</b> ${escapeHtml(PAYMENT_METHOD[String(o.paymentMethod || '').toUpperCase()] || o.paymentMethod || '-')}${troco != null ? ` · troco para ${brl(troco)}` : ''}</p></body></html>`
  // 29/09/2026: com 'noopener' o navegador devolve null e nada era impresso.
  // Abre normal e corta o vinculo com esta aba logo em seguida.
  const w = window.open('', '_blank')
  if (!w) return
  w.opener = null
  w.document.write(html)
  w.document.close()
  w.print()
}

function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-black/[0.06] bg-white p-4 sm:p-5">
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.08em] text-gray-500">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  )
}

export default function OrdersSection({ openOrderId, onOpenOrderConsumed }: { openOrderId?: string | null; onOpenOrderConsumed?: () => void }) {
  const [orders, setOrders] = useState<AdminOrderSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState(false)
  const [tab, setTab] = useState<Tab>('active')
  const [search, setSearch] = useState('')
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all')
  const [paymentFilter, setPaymentFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await ordersAPI.listSummary()
      setOrders(res.data)
      setListError(false)
    } catch {
      setListError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const t = window.setInterval(load, 60_000)
    return () => window.clearInterval(t)
  }, [load])

  // Vindo da Visao geral (clique num alerta): abre o pedido direto.
  useEffect(() => {
    if (openOrderId) {
      setSelectedId(openOrderId)
      onOpenOrderConsumed?.()
    }
  }, [openOrderId, onOpenOrderConsumed])

  const inTab = useCallback((o: AdminOrderSummary, t: Tab) => {
    if (t === 'all') return true
    if (t === 'cancelled') return CANCELLED.includes(o.status)
    if (t === 'done') return DONE.includes(o.status)
    const open = !CANCELLED.includes(o.status) && !DONE.includes(o.status)
    return t === 'scheduled' ? open && isScheduledAhead(o) : open && !isScheduledAhead(o)
  }, [])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    const digits = term.replace(/\D/g, '')
    const now = Date.now()
    return orders.filter((o) => {
      if (term) {
        const hay = `${o.customer?.name || ''} ${code(o.id)} ${o.id}`.toLowerCase()
        const byDigits = digits.length >= 3 && (String(o.erpDav || '').includes(digits) || String(o.customer?.whatsapp || '').replace(/\D/g, '').includes(digits))
        if (!hay.includes(term) && !byDigits) return false
      }
      if (paymentFilter && String(o.paymentMethod || '').toUpperCase() !== paymentFilter) return false
      if (dateFilter !== 'all') {
        const t = new Date(o.createdAt).getTime()
        if (dateFilter === 'today' && new Date(t).toDateString() !== new Date().toDateString()) return false
        if (dateFilter === '7d' && now - t > 7 * 86400000) return false
        if (dateFilter === '30d' && now - t > 30 * 86400000) return false
      }
      return true
    })
  }, [orders, search, paymentFilter, dateFilter])

  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.key, filtered.filter((o) => inTab(o, t.key)).length])) as Record<Tab, number>, [filtered, inTab])
  const rows = useMemo(() => {
    const list = filtered.filter((o) => inTab(o, tab))
    // Mais recente no topo (pedido do Jonathan, 29/09/2026); atrasado segue marcado.
    // Agendados: o mais proximo primeiro.
    if (tab === 'scheduled') return [...list].sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime())
    return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }, [filtered, tab, inTab])

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Abas + busca */}
      <div className="space-y-3">
        <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-sm transition-colors ${tab === t.key ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:text-gray-900'}`}
            >
              {t.label}
              <span className={`ml-1.5 tabular-nums ${tab === t.key ? 'text-white/70' : 'text-gray-400'}`}>{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[220px] flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, código, DAV ou telefone"
              className="h-10 w-full rounded-xl border border-black/[0.06] bg-white pl-9 pr-3 text-sm outline-none focus:border-gray-400"
            />
          </label>
          <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)} className="h-10 rounded-xl border border-black/[0.06] bg-white px-3 text-sm text-gray-700">
            <option value="all">Qualquer data</option>
            <option value="today">Hoje</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
          </select>
          <select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)} className="h-10 rounded-xl border border-black/[0.06] bg-white px-3 text-sm text-gray-700">
            <option value="">Todo pagamento</option>
            <option value="PIX">PIX</option>
            <option value="CARD">Cartão na entrega</option>
            <option value="CASH">Dinheiro</option>
            <option value="VOUCHER">Vale-alimentação</option>
          </select>
          <button type="button" onClick={load} aria-label="Atualizar lista" className="rounded-xl border border-black/[0.06] bg-white p-2.5 text-gray-500 hover:text-gray-900">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {listError && !orders.length && (
        <p className="flex items-center gap-2 rounded-2xl border border-black/[0.06] bg-white p-4 text-sm text-gray-600">
          <AlertCircle size={16} className="text-rose-700" /> Não foi possível carregar os pedidos.
          <button type="button" onClick={load} className="font-medium underline underline-offset-2">Tentar de novo</button>
        </p>
      )}

      {tab === 'done' && medianReady(rows) !== null && (
        <p className="px-1 text-sm text-gray-600">
          Metade destes pedidos passou no caixa em até <span className="font-medium text-gray-900">{duration(medianReady(rows)!)}</span>.
        </p>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-white/70" />
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-black/[0.06] bg-white p-8 text-center text-sm text-gray-400">Nenhum pedido aqui.</p>
      ) : (
        <ul className="divide-y divide-black/[0.05] overflow-hidden rounded-2xl border border-black/[0.06] bg-white">
          {rows.map((o) => {
            const late = isLate(o)
            const spent = DONE.includes(o.status) ? timeSummary(o) : null
            const diff = receiptDiff(o)
            const troco = changeFor(o.notes)
            const where = o.fulfillmentType === 'PICKUP' ? 'Retirada' : o.addressSnapshot?.neighborhood || 'Entrega'
            return (
              <li key={o.id}>
                <button type="button" onClick={() => setSelectedId(o.id)} className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-gray-50 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)_150px_20px] md:items-center">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-gray-900">{o.customer?.name || '—'}</span>
                    <span className="block truncate text-xs tabular-nums text-gray-500">
                      {o.erpDav ? `DAV ${o.erpDav}` : <span className="text-amber-700">sem DAV</span>} · {o._count?.items ?? 0} {o._count?.items === 1 ? 'item' : 'itens'} · {where}
                    </span>
                  </span>
                  <span className="order-3 md:order-none">
                    <StatusPill status={o.status} late={late} />
                    {o.earlyReceipt && <span className="mt-0.5 block text-xs font-medium text-rose-700">já passou no caixa</span>}
                    {late && !o.earlyReceipt && <span className="mt-0.5 block text-xs text-amber-800">parado há {duration(minutesSince(o.updatedAt))}</span>}
                    {o.pickerName && <span className="mt-0.5 block text-xs text-gray-600">{o.status === 'PICKING' ? 'separando' : 'separou'}: {o.pickerName}</span>}
                  </span>
                  <span className="order-4 text-right text-xs text-gray-500 md:order-none md:text-left">
                    <span className="block tabular-nums">{isScheduledAhead(o) ? whenLabel(o) : shortDate(o.createdAt)}</span>
                    {spent ? <span className="block text-gray-700">{spent.main}</span> : !CANCELLED.includes(o.status) && !isScheduledAhead(o) && <span className="block">{whenLabel(o)}</span>}
                  </span>
                  <span className="text-right text-sm tabular-nums text-gray-900">
                    {brl(o.total)}
                    <span className="block text-xs text-gray-500">{PAYMENT_METHOD[String(o.paymentMethod || '').toUpperCase()] || '—'}</span>
                    {troco != null && <span className="block text-xs text-gray-500">troco para {brl(troco)}</span>}
                    {diff !== 0 && <span className="block text-xs text-amber-800">cupom {signedBrl(diff)}</span>}
                  </span>
                  <ChevronRight size={16} className="hidden text-gray-300 group-hover:text-gray-500 md:block" />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {selectedId && (
        <OrderDetail
          orderId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={load}
        />
      )}
    </div>
  )
}

export function OrderDetail({ orderId, onClose, onChanged }: { orderId: string; onClose: () => void; onChanged: () => void }) {
  const [order, setOrder] = useState<AdminOrder | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  // Pergunta ao caixa, e nao ao status: o PDV pode faturar um pedido que ainda consta em separacao aqui.
  const [pdvReceipt, setPdvReceipt] = useState<PdvReceipt | null>(null)
  const early = Boolean(order?.earlyReceipt)
  useEffect(() => {
    if (!cancelOpen && !early) return
    let stale = false
    setPdvReceipt(null)
    ordersAPI.pdvReceipt(orderId)
      .then((res) => !stale && setPdvReceipt(res.data))
      .catch(() => !stale && setPdvReceipt({ state: 'UNKNOWN' }))
    return () => {
      stale = true
    }
  }, [cancelOpen, early, orderId])
  const [fixStatus, setFixStatus] = useState('')
  const [productOpen, setProductOpen] = useState<string | null>(null)
  const [allItems, setAllItems] = useState(false)
  const [people, setPeople] = useState<PickerPerson[]>([])
  // Muda ao fechar o cadastro: a foto trocada ali aparece no pedido na hora.
  const [photoVersion, setPhotoVersion] = useState(0)
  const closeProduct = () => {
    setProductOpen(null)
    setPhotoVersion(Date.now())
    reload()
  }

  const reload = useCallback(async () => {
    try {
      const res = await ordersAPI.getOne(orderId)
      setOrder(res.data)
    } catch (e) {
      setError(getApiErrorMessage(e, 'Não foi possível abrir o pedido.'))
    }
  }, [orderId])

  useEffect(() => {
    reload()
  }, [reload])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await reload()
      onChanged()
      return true
    } catch (e) {
      setError(getApiErrorMessage(e, 'Não foi possível concluir a ação.'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const status = order?.status || ''
  const terminal = CANCELLED.includes(status)
  // Acao principal conforme o momento (a separacao e a entrega andam pelos apps).
  const next: { label: string; status: string } | null =
    status === 'READY_FOR_DELIVERY' || status === 'OUT_FOR_DELIVERY'
      ? { label: 'Marcar como entregue', status: 'DELIVERED' }
      : status === 'READY_FOR_PICKUP' || status === 'DELIVERED'
        ? { label: 'Concluir pedido', status: 'COMPLETED' }
        : null
  // Compra grande: o que ja foi separado sem novidade fica recolhido, para os valores nao irem parar no fim.
  const shown = (group: { label: string; items: AdminOrderItem[] }) => (allItems || group.label !== 'Separados' || group.items.length <= 10 ? group.items : group.items.slice(0, 6))
  const troco = order ? changeFor(order.notes) : null
  const adjustment = order ? adjustmentBreakdown(order) : null
  const groups = order ? groupItems(order.items || []) : []
  const addr = order?.addressSnapshot
  const mapsUrl = addr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([addr.street, addr.number, addr.neighborhood, addr.city].filter(Boolean).join(', '))}` : ''
  const wa = order ? whatsappUrl(order.customer?.whatsapp, whatsappText(order)) : ''

  return (
    <>
      <WorkspaceDialog
        label="Pedido"
        onClose={onClose}
        closeOnEsc={!cancelOpen && !productOpen}
        title={
          <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs text-gray-500">#{code(orderId)}</p>
              {order && (
                <>
                  <div className="mt-1 flex items-center gap-2">
                    {order.erpDav ? (
                      <>
                        <span className="text-2xl font-semibold tabular-nums tracking-tight text-gray-900">DAV {order.erpDav}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(String(order.erpDav))
                            setCopied(true)
                            window.setTimeout(() => setCopied(false), 1500)
                          }}
                          aria-label="Copiar DAV"
                          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        >
                          {copied ? <Check size={16} className="text-emerald-700" /> : <Copy size={16} />}
                        </button>
                      </>
                    ) : (
                      <span className="text-lg text-amber-700">Sem DAV — não dá para puxar no caixa</span>
                    )}
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600">
                    <StatusPill status={order.status} />
                    <span className="font-medium text-gray-900">{order.customer?.name || 'Cliente'}</span>
                    <span>{order.fulfillmentType === 'PICKUP' ? 'Retirada na loja' : `Entrega${addr?.neighborhood ? ` · ${addr.neighborhood}` : ''}`}</span>
                    {isScheduledAhead(order) && <span>{whenLabel(order)}</span>}
                  </p>
                </>
              )}
            </div>
          </div>

          {order && (
            <div className="mt-4 flex flex-wrap gap-2">
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm text-gray-800 hover:bg-gray-50">
                  <MessageCircle size={15} /> WhatsApp
                </a>
              )}
              <button type="button" onClick={() => printOrder(order)} className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm text-gray-800 hover:bg-gray-50">
                <Printer size={15} /> Imprimir
              </button>
              {next && (
                <button type="button" disabled={busy} onClick={() => run(() => ordersAPI.updateStatus(order.id, next.status))} className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2 text-sm text-white hover:bg-gray-800 disabled:opacity-50">
                  <Check size={15} /> {next.label}
                </button>
              )}
              {!terminal && (
                <button type="button" onClick={() => setCancelOpen(true)} className="ml-auto rounded-xl px-3 py-2 text-sm text-rose-700 hover:bg-rose-50">
                  Cancelar pedido
                </button>
              )}
            </div>
          )}
          </>
        }
      >
        <div className="min-h-full space-y-3 bg-gray-50 p-4 sm:p-6">
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
              <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
          {!order && !error && <div className="h-40 animate-pulse rounded-2xl bg-white" />}

          {order && (
            <>
              {(order.riskLevel === 'HIGH' || order.riskLevel === 'MEDIUM') && !order.riskReviewedAt && !CANCELLED.includes(order.status) && !DONE.includes(order.status) && (
                <div role="alert" className={`flex flex-col gap-2 rounded-xl border p-3 text-sm sm:flex-row sm:items-center ${order.riskLevel === 'HIGH' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                  <span className="min-w-0 flex-1">
                    <strong>{order.riskLevel === 'HIGH' ? 'Risco alto: ligue para o cliente antes de separar.' : 'Pedido com sinal de atenção.'}</strong>
                    {order.riskReasons?.length ? <span className="block text-xs">{order.riskReasons.join(' · ')}</span> : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => fraudAPI.review(order.id).then(reload).catch(() => null)}
                    className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-xs text-gray-900 ring-1 ring-black/10"
                  >
                    Conferido
                  </button>
                </div>
              )}
              {order.earlyReceipt && (
                <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1">
                    <strong className="block">Este pedido já passou no caixa, mas continua em separação</strong>
                    <span className="block tabular-nums">
                      {[
                        order.earlyReceipt.number && `Cupom ${order.earlyReceipt.number}`,
                        pdvReceipt?.state === 'VALID' && pdvReceipt.cashier && `caixa ${pdvReceipt.cashier}`,
                        `visto em ${shortDate(order.earlyReceipt.at)}`,
                      ].filter(Boolean).join(' · ')}
                    </span>
                    {pdvReceipt?.state === 'VALID' && pdvReceipt.value != null && (
                      <span className="block font-medium tabular-nums">Cobrado {brl(pdvReceipt.value)} · Pedido sem frete {brl(order.total - Number(order.delivery || 0))}</span>
                    )}
                    <span className="mt-1 block">Cliente já atendido? Vincule: o pedido vai para {order.fulfillmentType === 'PICKUP' ? '"pronto para retirada"' : '"pronto para entrega"'} e o cliente não recebe aviso. Ainda separando? Envie ao caixa pelo app.</span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => run(() => ordersAPI.linkReceipt(order.id))} className="shrink-0 rounded-xl bg-gray-900 px-3 py-2 text-sm text-white hover:bg-gray-800 disabled:opacity-50">
                    Vincular ao cupom
                  </button>
                </div>
              )}
              {order.cancellationReason && CANCELLED.includes(order.status) && (
                <p className="rounded-xl border border-black/[0.06] bg-white p-3 text-sm text-gray-700"><span className="text-gray-500">Motivo do cancelamento:</span> {order.cancellationReason}</p>
              )}

              <div className="space-y-3 lg:space-y-4">
              <OrderAttention order={order} busy={busy} onReview={() => run(() => ordersAPI.reviewReceipt(order.id, true))} />
              <OrderStages order={order} />

              <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-4">
              <Block title="Itens" aside={<span className="text-right text-xs text-gray-600">{order.pickerName && <>{order.status === 'PICKING' ? 'Separando' : 'Separado por'}: <span className="font-medium text-gray-900">{order.pickerName}</span> · </>}{order.items?.length || 0} {order.items?.length === 1 ? 'item' : 'itens'}</span>}>
                {groups.map((group) => (
                  <div key={group.label} className="mt-4 first:mt-0">
                    {(groups.length > 1 || group.warn) && (
                      <h4 className={`mb-1 text-sm font-medium ${group.warn ? 'text-rose-700' : 'text-gray-900'}`}>
                        {group.label} <span className="font-normal text-gray-500">({group.items.length})</span>
                      </h4>
                    )}
                    <ul className="divide-y divide-black/[0.05]">
                    {shown(group).map((item) => {
                      const final = num(item.finalSubtotal)
                      const change = itemChange(item, order.items || [])
                      const method = item.pickMethod ? PICK_METHOD[item.pickMethod] || item.pickMethod : null
                      // Codigo lido diferente do EAN do cadastro: etiqueta da balanca ou EAN secundario.
                      const readCode = item.pickedBarcode && item.pickedBarcode !== item.product?.ean ? item.pickedBarcode : null
                      const added = item.addedByPicker || /Incluido durante separacao/.test(item.pickerNotes || '')
                      const replaced = order.items?.find((other) => other.substitutedByItemId === item.id)
                      const atCashier = item.id.startsWith('ajuste-')
                      const unit = isWeighed(item.product) ? ' kg' : ''
                      const asked = qty(item.requestedQuantity ?? item.quantity)
                      const got = item.fulfilledQuantity != null ? qty(item.fulfilledQuantity) : null
                      const cut = change.kind === 'missing' || item.status === 'SUBSTITUTED'
                      const open = change.kind === 'pending'
                      return (
                        <li key={item.id} className="flex items-start gap-3 py-2.5">
                          <button type="button" onClick={() => setProductOpen(item.productId)} tabIndex={-1} aria-hidden="true" className="shrink-0 rounded-lg hover:opacity-80">
                            <ItemPhoto key={photoVersion} ean={item.product?.ean} version={photoVersion} />
                          </button>
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => setProductOpen(item.productId)}
                              title="Abrir o cadastro do produto"
                              className="group/product text-left text-sm text-gray-900 underline-offset-2 hover:underline"
                            >
                              {item.product?.name || item.productId}
                              <Pencil size={12} aria-hidden="true" className="ml-1.5 inline-block align-baseline text-gray-400 group-hover/product:text-gray-700" />
                            </button>
                            {(added || replaced) && (
                              <span className="mt-0.5 flex w-fit rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">
                                {replaced ? `No lugar de ${replaced.product?.name || 'outro item'}` : atCashier ? 'Incluído no caixa' : 'Incluído pelo separador'}
                              </span>
                            )}
                            <p className="mt-0.5 text-xs tabular-nums text-gray-600">
                              {cut || !got ? `Pedido: ${asked}${unit}` : `${got}${unit} × ${brl(num(item.finalUnitPrice) ?? item.unitPrice)}`}
                              {!cut && !added && got && got !== asked && <span className="text-gray-500"> · pedido {asked}{unit}</span>}
                              {!added && (open || cut) && <span className="text-gray-500"> · {item.substitutionPolicy === 'DENY' ? 'cliente não quer troca' : 'aceita troca'}</span>}
                            </p>
                            <p className="mt-0.5 text-[11px] text-gray-500">
                              {item.product?.ean && <span className="font-mono">EAN {item.product.ean}</span>}
                              {method && <span className="text-gray-500">{item.product?.ean ? ' · ' : ''}{method}</span>}
                              {readCode && <span className="font-mono"> · lido {readCode}</span>}
                            </p>
                            {item.cutReason && item.cutReason !== 'Produto em falta' && <p className="mt-0.5 text-xs text-rose-700">{item.cutReason}</p>}
                            {pickerNote(item.pickerNotes) && item.pickerNotes !== 'Produto em falta' && <p className="mt-0.5 text-xs text-gray-500">{pickerNote(item.pickerNotes)}</p>}
                          </div>
                          <span className="shrink-0 text-right text-sm tabular-nums text-gray-900">
                            {!cut && brl(final ?? item.subtotal)}
                            {!added && final !== undefined && Math.abs(final - item.subtotal) > 0.009 && <span className="block text-xs text-gray-500 line-through">{brl(item.subtotal)}</span>}
                            {!cut && !added && Math.abs(change.diff) >= 0.01 && <span className="block text-xs text-gray-500">{signedBrl(change.diff)}</span>}
                          </span>
                        </li>
                      )
                    })}
                    </ul>
                    {shown(group).length < group.items.length && (
                      <button type="button" onClick={() => setAllItems(true)} className="mt-2 w-full rounded-xl border border-black/[0.08] py-2.5 text-sm text-gray-800 hover:bg-gray-50">
                        Mostrar os outros {group.items.length - shown(group).length} separados
                      </button>
                    )}
                  </div>
                ))}
              </Block>

              <div className="space-y-3">
                <Block title="Valores">
                  <dl className="space-y-1.5 text-sm">
                    {adjustment && Math.abs(adjustment.diff) >= 0.01 ? (
                      <>
                        {/* Ajuste explicado (08/10/2026): de onde vem a diferenca, nao so o percentual. */}
                        <div className="flex justify-between gap-3 text-gray-600"><dt>Aprovado pelo cliente no site</dt><dd className="tabular-nums">{brl(adjustment.approved)}</dd></div>
                        {adjustment.lines.map((line) => (
                          <div key={line.key} className="flex justify-between gap-3 text-gray-600">
                            <dt>{line.label}{line.count > 0 && ` (${line.count})`}</dt>
                            <dd className={`tabular-nums ${line.amount < 0 ? 'text-rose-700' : 'text-gray-900'}`}>{signedBrl(line.amount)}</dd>
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="flex justify-between gap-3 text-gray-600"><dt>Produtos</dt><dd className="tabular-nums">{brl(order.subtotal)}</dd></div>
                    )}
                    <div className="flex items-baseline justify-between gap-3 border-t border-black/[0.06] pt-2 text-gray-900">
                      <dt className="font-medium">Total do pedido</dt>
                      <dd className="text-lg font-semibold tabular-nums">{brl(order.total)}</dd>
                    </div>
                    <p className="text-xs text-gray-500">
                      {order.fulfillmentType === 'PICKUP' ? 'Retirada, sem frete' : order.delivery > 0 ? `Inclui frete de ${brl(order.delivery)}` : freeShippingNote(order.deliverySnapshot) || 'Frete grátis'}
                      {order.discount > 0 && ` · desconto de ${brl(order.discount)}`}
                    </p>
                  </dl>
                  <OrderReceipt order={order} busy={busy} onUndoReview={() => run(() => ordersAPI.reviewReceipt(order.id, false))} />
                </Block>

                <Block title="Pagamento">
                  <p className="text-sm text-gray-900">{PAYMENT_METHOD[String(order.paymentMethod || '').toUpperCase()] || order.paymentMethod || '—'}</p>
                  {troco != null && <p className="mt-0.5 text-sm text-gray-700">Troco para {brl(troco)}: levar <span className="font-medium tabular-nums">{brl(Math.max(0, troco - order.total))}</span></p>}
                  {!!order.receipt?.pagamento?.meios?.length && (
                    <p className="mt-0.5 text-xs text-gray-500">O caixa registrou {[...new Set(order.receipt.pagamento.meios.map((m) => m.descricao).filter(Boolean))].join(' e ')}</p>
                  )}
                </Block>

                <Block title="Cliente" aside={order.customerOrderNumber ? <span className="text-xs text-gray-600">{order.customerOrderNumber === 1 ? 'primeiro pedido' : `${order.customerOrderNumber}º pedido`}</span> : undefined}>
                  <p className="text-sm text-gray-900">{order.customer?.name || '—'}</p>
                  {order.customer?.whatsapp && <p className="text-sm tabular-nums text-gray-600">{order.customer.whatsapp}</p>}
                  {order.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700"><span className="text-gray-500">Observações:</span> {order.notes}</p>}
                </Block>

                <Block title={order.fulfillmentType === 'PICKUP' ? 'Retirada' : 'Entrega'} aside={mapsUrl && order.fulfillmentType !== 'PICKUP' ? <a href={mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900">Abrir mapa <ExternalLink size={12} /></a> : undefined}>
                  {order.fulfillmentType === 'PICKUP' || !addr ? (
                    <p className="text-sm text-gray-700">Na loja</p>
                  ) : (
                    <div className="space-y-0.5 text-sm text-gray-700">
                      <p>{addr.street}{addr.number ? `, ${addr.number}` : ''}{addr.complement ? ` · ${addr.complement}` : ''}</p>
                      <p className="text-gray-500">{[addr.neighborhood, addr.city].filter(Boolean).join(' · ')}</p>
                      {addr.reference && <p className="text-gray-500">Ref.: {addr.reference}</p>}
                    </div>
                  )}
                  {order.scheduledFor && <p className="mt-2 text-sm text-gray-700"><span className="text-gray-500">Agendado para</span> {shortDate(order.scheduledFor)}</p>}
                  {order.deliveryInstructions && <p className="mt-2 text-sm text-gray-700"><span className="text-gray-500">Instruções:</span> {order.deliveryInstructions}</p>}
                </Block>

                <Block title="Histórico">
                  <OrderHistory order={order} />
                </Block>

              {!terminal && (
                <details
                  className="rounded-2xl border border-black/[0.06] bg-white p-4 text-sm"
                  onToggle={(e) => {
                    if (e.currentTarget.open && order.pickingTaskId && !people.length) pickerPeopleAPI.list().then((r) => setPeople(r.data.filter((p) => p.active))).catch(() => null)
                  }}
                >
                  <summary className="cursor-pointer text-gray-600">Corrigir pagamento, separador ou etapa</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {order.pickingTaskId && people.length > 0 && (
                      <label className="text-xs text-gray-500 sm:col-span-2">
                        Quem separou
                        <select
                          value={people.find((p) => p.name === order.pickerName)?.id || ''}
                          disabled={busy}
                          onChange={(e) => e.target.value && run(() => pickerPeopleAPI.identify(order.pickingTaskId!, e.target.value))}
                          className="mt-1 h-10 w-full rounded-xl border border-black/[0.08] bg-white px-3 text-sm text-gray-900"
                        >
                          <option value="">{order.pickerName || 'Não informado'}</option>
                          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="text-xs text-gray-500">
                      Forma de pagamento
                      <select
                        value={String(order.paymentMethod || 'CASH').toUpperCase()}
                        disabled={busy}
                        onChange={(e) => run(() => ordersAPI.update(order.id, { paymentMethod: e.target.value }))}
                        className="mt-1 h-10 w-full rounded-xl border border-black/[0.08] bg-white px-3 text-sm text-gray-900"
                      >
                        {['CASH', 'PIX', 'CARD', 'VOUCHER'].map((m) => <option key={m} value={m}>{PAYMENT_METHOD[m]}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-gray-500">
                      Situação do pagamento
                      <select
                        value={String(order.paymentStatus || 'UNPAID').toUpperCase()}
                        disabled={busy}
                        onChange={(e) => run(() => ordersAPI.update(order.id, { paymentStatus: e.target.value }))}
                        className="mt-1 h-10 w-full rounded-xl border border-black/[0.08] bg-white px-3 text-sm text-gray-900"
                      >
                        {Object.entries(PAYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="mt-4 text-xs text-gray-500">Mude a etapa só para corrigir erro. A separação e a entrega atualizam a etapa sozinhas pelos apps, e o cliente é avisado da mudança.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <select value={fixStatus} onChange={(e) => setFixStatus(e.target.value)} className="h-10 flex-1 rounded-xl border border-black/[0.08] bg-white px-3 text-sm">
                      <option value="">Escolha a etapa correta…</option>
                      {ALL_STATUSES.filter((s) => s !== order.status && !CANCELLED.includes(s)).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                    <button
                      type="button"
                      disabled={!fixStatus || busy}
                      onClick={async () => {
                        if (!window.confirm(`Mudar o pedido #${code(order.id)} de "${STATUS_LABEL[order.status]}" para "${STATUS_LABEL[fixStatus]}"?`)) return
                        if (await run(() => ordersAPI.updateStatus(order.id, fixStatus))) setFixStatus('')
                      }}
                      className="rounded-xl border border-black/[0.08] px-3 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-40"
                    >
                      Aplicar
                    </button>
                  </div>
                </details>
              )}
              </div>
              </div>
              </div>
            </>
          )}
        </div>
      </WorkspaceDialog>

      {productOpen && (
        <Suspense fallback={null}>
          <ProductEditor productId={productOpen} onClose={closeProduct} onSaved={closeProduct} />
        </Suspense>
      )}

      {cancelOpen && order && createPortal(
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/30 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 sm:rounded-2xl">
            <h3 className="text-base font-semibold text-gray-900">Cancelar pedido #{code(order.id)}?</h3>
            {pdvReceipt?.state !== 'VALID' && <p className="mt-1 text-sm text-gray-500">O pedido é cancelado também no Solidcon, e o estoque e o horário reservados são liberados.</p>}
            <div aria-live="polite">
              {!pdvReceipt && <p className="mt-3 text-sm text-gray-500">Consultando o caixa…</p>}
              {pdvReceipt?.state === 'VALID' && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-medium">Este pedido já passou no caixa{pdvReceipt.cashier ? ` ${pdvReceipt.cashier}` : ''}.</p>
                  <p className="mt-1">
                    {pdvReceipt.number ? `Cupom ${pdvReceipt.number}` : 'Há um cupom'}{pdvReceipt.value != null && `, ${brl(pdvReceipt.value)}`}{pdvReceipt.payment && `, ${pdvReceipt.payment}`}. Cancele o cupom e devolva o pagamento no caixa. Cancelar aqui não desfaz a venda.
                  </p>
                </div>
              )}
              {pdvReceipt?.state === 'UNKNOWN' && (
                <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  {PAST_CHECKOUT.includes(order.status) ? 'Este pedido já passou no caixa. Cancelar aqui não desfaz a venda: cancele o cupom e devolva o pagamento no caixa.' : 'Não foi possível consultar o caixa. Confirme com o caixa se este pedido já foi passado antes de cancelar.'}
                </p>
              )}
            </div>
            <label className="mt-4 block text-xs text-gray-500">
              Motivo (obrigatório)
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                autoFocus
                placeholder="Ex.: cliente desistiu; produto indisponível"
                className="mt-1 w-full rounded-xl border border-black/[0.08] p-3 text-sm text-gray-900 outline-none focus:border-gray-400"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setCancelOpen(false)} className="rounded-xl px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">Voltar</button>
              <button
                type="button"
                disabled={busy || !pdvReceipt || cancelReason.trim().length < 3}
                onClick={async () => {
                  if (await run(() => ordersAPI.updateStatus(order.id, 'CANCELLED', cancelReason.trim()))) {
                    setCancelOpen(false)
                    setCancelReason('')
                  }
                }}
                className="rounded-xl bg-rose-700 px-4 py-2 text-sm text-white hover:bg-rose-800 disabled:opacity-40"
              >
                {busy ? 'Cancelando…' : pdvReceipt?.state === 'VALID' ? 'Cancelar só no admin' : 'Cancelar pedido'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
