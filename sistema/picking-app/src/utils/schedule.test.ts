// Rodar com o vitest da loja: cd sistema/frontend && npx vitest run --root ../picking-app src/utils/schedule.test.ts
import { describe, expect, it } from 'vitest'
import { scheduleInfo } from './schedule'

describe('pedido agendado', () => {
  const at = '2026-12-24T10:00:00Z' // 07:00 na loja

  it('diz para quando é e a partir de quando separar', () => {
    expect(scheduleInfo(at, new Date('2026-12-24T01:00:00Z'))).toEqual({ when: 'amanhã 07:00', startAt: 'amanhã 06:00' })
    expect(scheduleInfo(at, new Date('2026-12-24T07:00:00Z'))).toEqual({ when: 'hoje 07:00', startAt: 'hoje 06:00' })
  })

  it('a 1 h ou menos do horário, já é hora de separar', () => {
    expect(scheduleInfo(at, new Date('2026-12-24T09:00:00Z'))).toEqual({ when: 'hoje 07:00', startAt: null })
  })

  it('usa o horário da loja que vem da API', () => {
    expect(scheduleInfo(at, new Date('2026-12-24T07:00:00Z'), at)).toEqual({ when: 'hoje 07:00', startAt: 'hoje 07:00' })
  })

  it('sem agendamento não mostra nada', () => {
    expect(scheduleInfo(null)).toBeNull()
    expect(scheduleInfo('lixo')).toBeNull()
  })
})
