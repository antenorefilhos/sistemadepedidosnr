import { commissionReport, INITIAL_PERCENT, percentAt, Rate, Sale } from './picker-commission'
import { PickerCommissionService } from './picker-commission.service'

const d = (iso: string) => new Date(`${iso}T15:00:00Z`)
const sale = (value: number | null, at: string, personId: string | null = 'a', name: string | null = 'Ana'): Sale => ({ orderId: `${at}-${value}`, dav: '1', at: d(at), value, personId, name })
const people = [{ id: 'a', name: 'Ana', active: true }, { id: 'b', name: 'Bia', active: true }]
const rates: Rate[] = [{ personId: 'a', percent: 0.5, since: d('2026-12-30') }, { personId: 'a', percent: 1, since: d('2027-01-16') }]

describe('comissao de quem separa', () => {
  it('a venda antiga mantem o percentual da epoca', () => {
    const r = commissionReport({ sales: [sale(200, '2027-01-10'), sale(100, '2027-01-20')], rates, people, now: d('2027-01-31') })
    const ana = r.people[0]
    expect(ana).toMatchObject({ name: 'Ana', percent: 1, orders: 2, sales: 300, commission: 2 })
    expect(ana.lines).toEqual([{ percent: 0.5, sales: 200, commission: 1 }, { percent: 1, sales: 100, commission: 1 }])
    expect(r.people[1]).toMatchObject({ name: 'Bia', percent: 0.5, orders: 0, commission: 0 })
  })

  it('arredonda no total, nao pedido a pedido', () => {
    const sales = Array.from({ length: 10 }, (_, i) => ({ ...sale(30.9, '2027-01-02'), orderId: String(i) }))
    // 0,1545 por pedido: arredondado um a um daria 1,50.
    expect(commissionReport({ sales, rates, people, now: d('2027-01-03') }).people[0].commission).toBe(1.55)
  })

  it('sem nome e sem valor de cupom ficam fora da conta, mas aparecem', () => {
    const r = commissionReport({ sales: [sale(50, '2027-01-02', null, null), sale(null, '2027-01-02')], rates, people, now: d('2027-01-03') })
    expect(r.unnamed).toHaveLength(1)
    expect(r).toMatchObject({ waitingReceipt: 1, totals: { orders: 0, sales: 0, commission: 0 } })
  })

  it('pessoa apagada do cadastro continua recebendo o que separou', () => {
    const r = commissionReport({ sales: [sale(100, '2027-01-02')], rates, people: [], now: d('2027-01-03') })
    expect(r.people[0]).toMatchObject({ name: 'Ana', exists: false, commission: 0.5 })
  })

  it('mudanca para todos vale por cima da individual, dali para a frente', () => {
    const all: Rate[] = [...rates, { personId: null, percent: 2, since: d('2027-02-01') }]
    expect(percentAt(all, 'a', d('2027-01-20'))).toBe(1)
    expect(percentAt(all, 'a', d('2027-02-02'))).toBe(2)
    expect(percentAt(all, 'nova', d('2027-01-20'))).toBe(INITIAL_PERCENT)
    expect(percentAt(all, 'nova', d('2027-02-02'))).toBe(2)
  })

  it('apagado sem percentual proprio nao tem a venda antiga recalculada', () => {
    const r = commissionReport({ sales: [sale(100, '2027-01-02', 'x', 'Rita')], rates: [{ personId: null, percent: 1, since: d('2027-01-16') }], people: [], now: d('2027-01-31') })
    expect(r.people[0]).toMatchObject({ name: 'Rita', commission: 0.5 })
  })
})

describe('PickerCommissionService', () => {
  const build = (enabled: boolean, history: Rate[] = []) => {
    const prisma = {
      pickerPerson: {
        findMany: jest.fn().mockResolvedValue([{ id: 'a', name: 'Ana', active: true, createdAt: d('2026-12-30'), tenantId: 't', storeId: 's', erpCode: 2, erpPercent: 0 }]),
        findFirst: jest.fn().mockResolvedValue({ id: 'a' }),
        update: jest.fn(),
      },
      pickerCommissionRate: { findMany: jest.fn().mockResolvedValue(history), create: jest.fn() },
      pickerCommissionPeriod: { findMany: jest.fn().mockResolvedValue(enabled ? [{ startedAt: d('2026-12-30'), endedAt: null }] : []), create: jest.fn(), updateMany: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([]),
    }
    const api = { setSellerCommission: jest.fn().mockResolvedValue(undefined) }
    return { prisma, api, service: new PickerCommissionService(prisma as never, api as never, { isEnabled: jest.fn().mockResolvedValue(true) } as never) }
  }
  const ctx = { tenantId: 't', storeId: 's' }

  it('mudar o percentual grava linha nova; pessoa de fora e recusada', async () => {
    const { service, prisma } = build(false)
    await service.setPercent(1, 'a', ctx)
    await service.setPercent(0.75, undefined, ctx)
    expect(prisma.pickerCommissionRate.create.mock.calls.map(([c]) => [c.data.personId, c.data.percent])).toEqual([['a', 1], [null, 0.75]])
    prisma.pickerPerson.findFirst.mockResolvedValueOnce(null)
    await expect(service.setPercent(1, 'outra', ctx)).rejects.toThrow('não encontrado')
  })

  it('desligada nao chama o ERP; ligada manda o percentual e guarda o confirmado', async () => {
    const off = build(false)
    await off.service.syncErp()
    expect(off.api.setSellerCommission).not.toHaveBeenCalled()
    const on = build(true)
    await on.service.syncErp()
    expect(on.api.setSellerCommission).toHaveBeenCalledWith(2, 0.5)
    expect(on.prisma.pickerPerson.update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { erpPercent: 0.5 } })
  })

  it('ERP fora nao trava o admin e nao marca como confirmado', async () => {
    const { service, api, prisma } = build(true)
    api.setSellerCommission.mockRejectedValue(new Error('timeout'))
    await expect(service.setEnabled(true, ctx)).resolves.toBeUndefined()
    expect(prisma.pickerPerson.update).not.toHaveBeenCalled()
  })

  it('so conta o que passou no caixa com a chave ligada, e o mes segue Brasilia', async () => {
    const { service, prisma } = build(true)
    prisma.pickerCommissionPeriod.findMany.mockResolvedValue([{ startedAt: d('2027-01-05'), endedAt: d('2027-01-10') }, { startedAt: d('2027-01-20'), endedAt: null }])
    prisma.$queryRaw.mockResolvedValue([sale(100, '2027-01-04'), sale(100, '2027-01-06'), sale(100, '2027-01-12'), sale(100, '2027-01-25'), sale(100, '2027-01-12', null, null)])
    const r = await service.report('2027-01', ctx)
    expect(r).toMatchObject({ enabled: true, since: d('2027-01-20'), unnamed: [], totals: { orders: 2, sales: 200, commission: 1 } })
    expect(prisma.$queryRaw.mock.calls[0].slice(1, 3)).toEqual([new Date('2027-01-01T03:00:00Z'), new Date('2027-02-01T03:00:00Z')])
    await expect(service.report('janeiro', ctx)).rejects.toThrow('mês')
  })

  it('ligar abre um periodo so; desligar fecha o aberto', async () => {
    const off = build(false)
    await off.service.setEnabled(true, ctx)
    expect(off.prisma.pickerCommissionPeriod.create).toHaveBeenCalledWith({ data: ctx })
    const on = build(true)
    await on.service.setEnabled(true, ctx)
    expect(on.prisma.pickerCommissionPeriod.create).not.toHaveBeenCalled()
    await on.service.setEnabled(false, ctx)
    expect(on.prisma.pickerCommissionPeriod.updateMany).toHaveBeenCalledWith({ where: { ...ctx, endedAt: null }, data: { endedAt: expect.any(Date) } })
  })
})
