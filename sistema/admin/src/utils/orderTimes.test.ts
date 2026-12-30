import { describe, expect, it } from 'vitest'
import { duration, groupEvents, medianReady, orderStages, timeSummary } from './orderTimes'

const at = (day: number, hm: string) => `2026-12-${day}T${hm}:00.000Z`
const done = { status: 'COMPLETED', fulfillmentType: 'DELIVERY', createdAt: at(29, '11:39') }
const times = { pickingStartedAt: at(29, '12:38'), sentToCashierAt: at(29, '13:13'), invoicedAt: at(29, '13:34'), deliveredAt: at(29, '15:43'), completedAt: at(29, '15:43') }

describe('timeSummary', () => {
  it('concluido no mesmo dia: tempo total e tempo ate o caixa', () => {
    expect(timeSummary({ ...done, times })).toEqual({ main: 'Concluído em 4 h 4 min', detail: 'Passou no caixa com 1 h 55 min.' })
  })
  it('conclusao clicada no dia seguinte nao vira "levou 24 h"', () => {
    const s = timeSummary({ ...done, times: { ...times, deliveredAt: at(30, '13:34'), completedAt: at(30, '13:34') } })!
    expect(s.main).toBe('Pronto em 1 h 55 min')
    expect(s.detail).toContain('1 dia depois')
  })
  it('agendado conta do inicio da separacao', () => {
    expect(timeSummary({ ...done, createdAt: at(27, '20:00'), scheduledFor: at(29, '15:00'), times })).toEqual({ main: 'Concluído em 3 h 5 min', detail: 'Agendado: conta do início da separação. Passou no caixa com 56 min.' })
  })
  it('em andamento e cancelado', () => {
    expect(timeSummary({ ...done, status: 'PICKING', times: {} }, new Date(at(29, '12:00')))!.main).toBe('Em andamento há 21 min')
    expect(timeSummary({ ...done, status: 'CANCELLED', times })).toBeNull()
  })
})

describe('orderStages', () => {
  it('mostra o tempo entre as etapas', () => {
    expect(orderStages({ ...done, times }).map((s) => s.took)).toEqual([null, 'esperou 59 min', 'separado em 35 min', '21 min no caixa', 'marcado 2 h 9 min depois'])
  })
  it('marca so a proxima etapa como atual', () => {
    const s = orderStages({ ...done, status: 'READY_FOR_CHECKOUT', times: { pickingStartedAt: times.pickingStartedAt, sentToCashierAt: times.sentToCashierAt } })
    expect(s.filter((x) => x.current).map((x) => x.key)).toEqual(['invoiced'])
  })
  it('cancelado nao tem etapa atual', () => {
    expect(orderStages({ ...done, status: 'CANCELLED' }).some((s) => s.current)).toBe(false)
  })
})

it('duration', () => {
  expect([0, 59, 60, 1439, 1440, 1620].map(duration)).toEqual(['menos de 1 min', '59 min', '1 h', '23 h 59 min', '1 dia', '1 dia 3 h'])
})

it('medianReady ignora pedido sem cupom', () => {
  expect(medianReady([{ ...done, times }, { ...done, times: {} }])).toBe(115)
  expect(medianReady([])).toBeNull()
})

it('groupEvents junta os itens seguidos e tira a tarefa criada junto com o inicio', () => {
  const g = groupEvents(['created', 'picking_task_created', 'picking_started', 'item_picked', 'item_missing', 'sent_to_cashier', 'item_picked'].map((t) => ({ type: `order.${t}` })))
  expect(g.map((x) => (x.item ? x.events.length : x.events[0].type))).toEqual(['order.created', 'order.picking_started', 2, 'order.sent_to_cashier', 1])
})
