import type { HoursConfig } from './delivery-hours'
import { isStoreOpen, pickingAlertFrom, pickingArrivalAt } from './picking-alert'

const day = { enabled: true, windows: [{ start: '07:00', end: '20:50' }] }
const config: HoursConfig = {
  weekly: { 0: day, 1: day, 2: day, 3: day, 4: day, 5: day, 6: day },
  specialDates: [
    { date: '2026-12-24', windows: [{ start: '07:00', end: '18:30' }] },
    { date: '2026-12-25', closed: true },
  ],
}
const at = (s: string) => new Date(`${s}:00-03:00`)

describe('aviso de separacao so com a loja aberta', () => {
  it('agendado para a abertura cobra na abertura, nao 1 h antes', () => {
    const order = { createdAt: at('2026-12-23T21:00'), scheduledFor: at('2026-12-24T07:00') }
    expect(pickingAlertFrom(config, order)).toEqual(at('2026-12-24T07:00'))
  })

  it('agendado para o meio do dia continua 1 h antes', () => {
    const order = { createdAt: at('2026-12-23T10:00'), scheduledFor: at('2026-12-24T15:00') }
    expect(pickingAlertFrom(config, order)).toEqual(at('2026-12-24T14:00'))
  })

  it('pedido feito com a loja fechada espera abrir, pulando o feriado', () => {
    expect(pickingArrivalAt(config, { createdAt: at('2026-12-24T19:00') })).toEqual(at('2026-12-26T07:00'))
    expect(pickingArrivalAt(config, { createdAt: at('2026-12-24T10:00') })).toEqual(at('2026-12-24T10:00'))
  })

  it('sabe se esta aberta; sem horario cadastrado, sempre', () => {
    expect(isStoreOpen(config, at('2026-12-24T06:59'))).toBe(false)
    expect(isStoreOpen(config, at('2026-12-24T07:00'))).toBe(true)
    expect(isStoreOpen(config, at('2026-12-25T10:00'))).toBe(false)
    expect(isStoreOpen(null, at('2026-12-25T03:00'))).toBe(true)
  })
})
