// Conta da comissao de quem separa (JON-290, regra do Jonathan em 30/12/2026):
// percentual sobre o valor do CUPOM, sem frete (o frete nao entra no cupom), de
// pedido nao cancelado. A venda usa o percentual que valia na hora do cupom.

export type Sale = { orderId: string; dav: string | null; at: Date; value: number | null; personId: string | null; name: string | null }
/** `personId` vazio vale para todos, inclusive quem entrar depois. */
export type Rate = { personId: string | null; percent: number; since: Date }
export type Person = { id: string; name: string; active: boolean }

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

export type Period = { startedAt: Date; endedAt: Date | null }

/** A comissao estava ligada naquela hora? */
export const isOnAt = (periods: Period[], at: Date) => periods.some((p) => p.startedAt <= at && (!p.endedAt || at < p.endedAt))

/** Percentual de partida, antes de qualquer mudanca. */
export const INITIAL_PERCENT = 0.5

/** Percentual que valia naquela hora: a ultima mudanca da pessoa ou de todos. */
export function percentAt(rates: Rate[], personId: string | null, at: Date): number {
  let found: Rate | undefined
  for (const r of rates) if ((r.personId === null || r.personId === personId) && r.since <= at && (!found || r.since >= found.since)) found = r
  return found ? found.percent : INITIAL_PERCENT
}

export type CommissionLine = { percent: number; sales: number; commission: number }

export function commissionReport(input: { sales: Sale[]; rates: Rate[]; people: Person[]; now: Date }) {
  const { sales, rates, people, now } = input
  const rows = new Map(
    people.map((p) => [p.id, { personId: p.id, name: p.name, active: p.active, exists: true, percent: percentAt(rates, p.id, now), orders: 0, sales: 0, commission: 0, lines: [] as CommissionLine[], items: [] as Array<{ orderId: string; dav: string | null; at: Date; value: number; percent: number }> }]),
  )
  const unnamed: Array<{ orderId: string; dav: string | null; at: Date; value: number }> = []
  let waitingReceipt = 0
  for (const s of sales) {
    // Cupom emitido agora: o valor chega na conferencia, em ate 15 minutos.
    if (s.value === null) {
      waitingReceipt++
      continue
    }
    if (!s.personId) {
      unnamed.push({ orderId: s.orderId, dav: s.dav, at: s.at, value: s.value })
      continue
    }
    const percent = percentAt(rates, s.personId, s.at)
    // Pessoa apagada do cadastro continua na conta, com o nome guardado no pedido.
    const row = rows.get(s.personId) || { personId: s.personId, name: s.name || 'Apagado do cadastro', active: false, exists: false, percent, orders: 0, sales: 0, commission: 0, lines: [], items: [] }
    rows.set(s.personId, row)
    row.orders++
    row.items.push({ orderId: s.orderId, dav: s.dav, at: s.at, value: s.value, percent })
    const line = row.lines.find((l) => l.percent === percent)
    if (line) line.sales = round2(line.sales + s.value)
    else row.lines.push({ percent, sales: round2(s.value), commission: 0 })
  }
  // Arredonda uma vez por percentual, para bater com "vendas x percentual" na calculadora.
  for (const row of rows.values()) {
    for (const line of row.lines) line.commission = round2((line.sales * line.percent) / 100)
    row.sales = round2(row.lines.reduce((sum, l) => sum + l.sales, 0))
    row.commission = round2(row.lines.reduce((sum, l) => sum + l.commission, 0))
  }
  const list = [...rows.values()].sort((a, b) => b.commission - a.commission || a.name.localeCompare(b.name))
  return {
    people: list,
    unnamed,
    waitingReceipt,
    totals: {
      orders: list.reduce((sum, r) => sum + r.orders, 0),
      sales: round2(list.reduce((sum, r) => sum + r.sales, 0)),
      commission: round2(list.reduce((sum, r) => sum + r.commission, 0)),
    },
  }
}
