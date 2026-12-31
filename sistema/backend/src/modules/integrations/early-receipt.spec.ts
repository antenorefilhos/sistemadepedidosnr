import { OrderOrchestrationService } from './order-orchestration.service'
import { earlyReceipt } from '../orders/order-insights'

const build = (order: Record<string, unknown> | null, receipt: Record<string, unknown> = { state: 'VALID', number: 217211, value: 24.96 }, early: unknown = null, claim = 1) => {
  const tx = {
    order: { updateMany: jest.fn().mockResolvedValue({ count: claim }) },
    pickingTask: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    orderEvent: { create: jest.fn().mockResolvedValue({}) },
  }
  const prisma = {
    order: { findFirst: jest.fn().mockResolvedValue(order), findUnique: jest.fn().mockResolvedValue(order) },
    orderEvent: { findFirst: jest.fn().mockResolvedValue(early), create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  }
  const notifications = { notifyOrderStatusChange: jest.fn(), notifyDeliveryTeamOrderReady: jest.fn() }
  const service = new OrderOrchestrationService({} as never, {} as never, prisma as never, {} as never, notifications as never)
  service.pdvReceipt = jest.fn().mockResolvedValue(receipt)
  service.reconcileInvoicedOrder = jest.fn().mockResolvedValue({})
  return { service, prisma, tx, notifications }
}
const picking = { id: 'o1', status: 'PICKING', fulfillmentType: 'DELIVERY', erpDav: '102296', tenantId: 't', storeId: 's' }

describe('noteEarlyInvoice', () => {
  it('registra uma vez so, mesmo com o aviso repetido', async () => {
    const first = build(picking)
    await expect(first.service.noteEarlyInvoice('o1', { number: 217211 })).resolves.toBe(true)
    expect(first.prisma.orderEvent.create).toHaveBeenCalledTimes(1)
    const again = build(picking, undefined, { id: 'e1' })
    await expect(again.service.noteEarlyInvoice('o1')).resolves.toBe(false)
    expect(again.prisma.orderEvent.create).not.toHaveBeenCalled()
  })

  it('pedido que ja saiu da separacao nao ganha aviso', async () => {
    const { service, prisma } = build({ ...picking, status: 'READY_FOR_CHECKOUT' })
    await expect(service.noteEarlyInvoice('o1')).resolves.toBe(false)
    expect(prisma.orderEvent.create).not.toHaveBeenCalled()
  })
})

describe('linkReceipt', () => {
  it('avanca, fecha a tarefa, guarda a hora em que o cupom foi visto e nao avisa o cliente', async () => {
    const at = new Date('2026-12-31T00:01:58Z')
    const { service, tx, notifications } = build(picking, undefined, { createdAt: at })
    await expect(service.linkReceipt(undefined, 'o1', { actorType: 'ADMIN', actorId: 'a1' })).resolves.toMatchObject({ status: 'READY_FOR_DELIVERY' })
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', status: 'PICKING' }, data: { status: 'READY_FOR_DELIVERY' } })
    expect(tx.pickingTask.updateMany).toHaveBeenCalled()
    expect(tx.orderEvent.create.mock.calls[0][0].data).toMatchObject({ type: 'order.invoiced', createdAt: at, actorId: 'a1', payload: { nrCupom: 217211 } })
    expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled()
  })

  it('retirada vai para pronto para retirada', async () => {
    const { service } = build({ ...picking, fulfillmentType: 'PICKUP' })
    await expect(service.linkReceipt(undefined, 'o1')).resolves.toMatchObject({ status: 'READY_FOR_PICKUP' })
  })

  it.each([
    [{ state: 'NONE' }, 'Não há cupom'],
    [{ state: 'UNKNOWN' }, 'não respondeu'],
  ])('sem cupom confirmado (%j) nao mexe em nada', async (receipt, message) => {
    const { service, prisma } = build(picking, receipt)
    await expect(service.linkReceipt(undefined, 'o1')).rejects.toThrow(message)
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it('pedido fora da separacao, ou que mudou no meio, e recusado', async () => {
    await expect(build({ ...picking, status: 'COMPLETED' }).service.linkReceipt(undefined, 'o1')).rejects.toThrow('já saiu')
    const race = build(picking, undefined, null, 0)
    await expect(race.service.linkReceipt(undefined, 'o1')).rejects.toThrow('mudou de etapa')
    expect(race.tx.orderEvent.create).not.toHaveBeenCalled()
  })
})

describe('earlyReceipt', () => {
  const events = [{ type: 'order.invoiced_early', createdAt: new Date(0), payload: { nrCupom: 217211, valorCupom: 24.96 } }]
  it('aparece so enquanto o pedido esta em separacao', () => {
    expect(earlyReceipt('PICKING', events)).toEqual({ at: new Date(0), number: 217211, value: 24.96 })
    expect(earlyReceipt('READY_FOR_CHECKOUT', events)).toBeNull()
    expect(earlyReceipt('CANCELLED', events)).toBeNull()
    expect(earlyReceipt('PICKING', [])).toBeNull()
  })
})

describe('pdvReceipt: o cupom tem que ser do mesmo DAV', () => {
  it.each([['102296', 'VALID'], ['102295', 'UNKNOWN']])('caixa responde DAV %s -> %s', async (numeroDAV, state) => {
    const api = { getOrderStatus: jest.fn().mockResolvedValue({ numeroDAV, statusGeral: 'FATURADO_NO_PDV', faturamento: { numeroCupom: 217211, valorCupom: 24.96 } }) }
    const prisma = { order: { findFirst: jest.fn().mockResolvedValue({ erpDav: '102296' }) }, auditLog: { findFirst: jest.fn().mockResolvedValue(null) } }
    const service = new OrderOrchestrationService({} as never, api as never, prisma as never, { isEnabled: async () => true } as never, {} as never)
    await expect(service.pdvReceipt(undefined, 'order_8188033a-2060-454b-8f22-77d33e60c11b')).resolves.toMatchObject({ state })
  })
})
