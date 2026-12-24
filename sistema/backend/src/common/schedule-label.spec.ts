import { scheduleLabel } from './schedule-label'

describe('scheduleLabel', () => {
  // 23:30 de 23/12 na loja; em UTC já é dia 24.
  const now = new Date('2026-12-24T02:30:00Z')

  it('usa o dia da loja, não o dia UTC', () => {
    expect(scheduleLabel(new Date('2026-12-24T02:45:00Z'), now)).toBe('hoje 23:45')
    expect(scheduleLabel(new Date('2026-12-24T10:00:00Z'), now)).toBe('amanhã 07:00')
    expect(scheduleLabel(new Date('2026-12-26T17:00:00Z'), now)).toBe('26/12 14:00')
  })

  it('pedido sem agendamento não tem rótulo', () => {
    expect(scheduleLabel(null, now)).toBeNull()
  })
})
