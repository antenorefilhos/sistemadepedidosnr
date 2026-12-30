// Quanto tempo o pedido levou (30/12/2026). As horas vem dos eventos do pedido;
// a do cupom e gravada pelo PDV, e "entregue"/"concluido" e um clique da
// equipe, muitas vezes no dia seguinte. Por isso o tempo ate o cupom aparece
// sempre, e uma conclusao marcada muito depois dele nao vira "levou 23 h".

export type OrderTimes = {
  pickingStartedAt?: string | null
  sentToCashierAt?: string | null
  invoicedAt?: string | null
  outForDeliveryAt?: string | null
  deliveredAt?: string | null
  completedAt?: string | null
}
export type TimedOrder = { status: string; createdAt: string; scheduledFor?: string | null; fulfillmentType?: string | null; times?: OrderTimes }

/** Clique de "entregue" mais que isto depois do cupom nao e a hora da entrega. */
export const LATE_CLICK_MIN = 180
const FINISHED = ['DELIVERED', 'COMPLETED', 'PARTIALLY_CANCELLED']
const CANCELLED = ['CANCELLED', 'REFUNDED']

export const minutesBetween = (from?: string | null, to?: string | null) =>
  from && to ? Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000)) : null

export function duration(min: number): string {
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  if (min < 1440) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
  const days = Math.floor(min / 1440)
  const hours = Math.floor((min % 1440) / 60)
  return `${days} ${days === 1 ? 'dia' : 'dias'}${hours ? ` ${hours} h` : ''}`
}

/** Pedido agendado espera de proposito: o relogio comeca na separacao. */
const clockStart = (o: TimedOrder) => (o.scheduledFor ? o.times?.pickingStartedAt : o.createdAt)
const finishedAt = (o: TimedOrder) => (FINISHED.includes(o.status) ? o.times?.deliveredAt || o.times?.completedAt || null : null)

/** Minutos do pedido (ou do inicio da separacao, se agendado) ate o cupom. */
export const minutesToReady = (o: TimedOrder) => minutesBetween(clockStart(o), o.times?.invoicedAt)

export type TimeSummary = { main: string; detail?: string }

export function timeSummary(o: TimedOrder, now = new Date()): TimeSummary | null {
  if (CANCELLED.includes(o.status)) return null
  const start = clockStart(o)
  const scheduled = o.scheduledFor ? 'Agendado: conta do início da separação. ' : ''
  const ready = minutesToReady(o)
  const end = finishedAt(o)
  if (end) {
    const total = minutesBetween(start, end)
    if (total === null) return null
    const afterReceipt = minutesBetween(o.times?.outForDeliveryAt || o.times?.invoicedAt, end)
    if (ready !== null && afterReceipt !== null && afterReceipt > LATE_CLICK_MIN) {
      return { main: `Pronto em ${duration(ready)}`, detail: `${scheduled}A conclusão só foi marcada ${duration(afterReceipt)} depois; a entrega pode ter sido antes.` }
    }
    return { main: `Concluído em ${duration(total)}`, detail: `${scheduled}${ready !== null ? `Passou no caixa com ${duration(ready)}.` : ''}`.trim() || undefined }
  }
  const running = minutesBetween(start, now.toISOString())
  if (running === null) return null
  return ready !== null
    ? { main: `Pronto em ${duration(ready)}`, detail: `${scheduled}Falta marcar a conclusão.` }
    : { main: `Em andamento há ${duration(running)}` }
}

export type Stage = { key: string; label: string; at: string | null; took: string | null; current: boolean }

/** As etapas do pedido na ordem, com o tempo gasto entre uma e outra. */
export function orderStages(o: TimedOrder): Stage[] {
  const t = o.times || {}
  const pickup = o.fulfillmentType === 'PICKUP'
  const steps: Array<{ key: string; label: string; at?: string | null; took: (d: string) => string }> = [
    { key: 'created', label: 'Pedido feito', at: o.createdAt, took: () => '' },
    { key: 'picking', label: 'Separação começou', at: t.pickingStartedAt, took: (d) => (o.scheduledFor ? 'pedido agendado' : `esperou ${d}`) },
    { key: 'cashier', label: 'Foi para o caixa', at: t.sentToCashierAt, took: (d) => `separado em ${d}` },
    { key: 'invoiced', label: 'Cupom emitido', at: t.invoicedAt, took: (d) => `${d} no caixa` },
  ]
  if (!pickup && t.outForDeliveryAt) steps.push({ key: 'out', label: 'Saiu para entrega', at: t.outForDeliveryAt, took: (d) => `${d} depois do cupom` })
  steps.push({ key: 'end', label: pickup ? 'Retirado' : 'Entregue', at: finishedAt(o), took: (d) => `marcado ${d} depois` })

  let previous: string | null = null
  let foundCurrent = CANCELLED.includes(o.status)
  return steps.map((s) => {
    const at = s.at || null
    const min = minutesBetween(previous, at)
    if (at) previous = at
    const current = !at && !foundCurrent
    if (current) foundCurrent = true
    return { key: s.key, label: s.label, at, took: min === null ? null : s.took(duration(min)) || null, current }
  })
}

/** Metade dos pedidos ficou pronta em ate X minutos (a media e puxada por poucos). */
export function medianReady(orders: TimedOrder[]): number | null {
  const all = orders.map(minutesToReady).filter((m): m is number => m !== null).sort((a, b) => a - b)
  return all.length ? all[Math.floor((all.length - 1) / 2)] : null
}

/** Junta os registros de item seguidos num bloco so: um pedido tinha ate 50 linhas. */
export function groupEvents<T extends { type: string }>(events: T[]): Array<{ item: boolean; events: T[] }> {
  const isItem = (type: string) => /^order\.(item_|added_item_)/.test(type)
  // A tarefa e criada junto com o inicio da separacao: dizer uma vez basta.
  const started = events.some((e) => e.type === 'order.picking_started')
  const out: Array<{ item: boolean; events: T[] }> = []
  for (const e of events) {
    if (e.type === 'order.picking_task_created' && started) continue
    const last = out[out.length - 1]
    if (isItem(e.type) && last?.item) last.events.push(e)
    else out.push({ item: isItem(e.type), events: [e] })
  }
  return out
}
