import { erpItemsPayload, PickedItemsSyncService } from './picked-items-sync.service'

const item = (erpProductId: number | null, status: string, fulfilledQuantity: number | null, extra = {}) => ({
  status, quantity: 1, fulfilledQuantity, cutReason: null, product: { erpProductId }, ...extra,
})

describe('erpItemsPayload', () => {
  it('item incluido na separacao leva preco e EAN; o do cliente, nao', () => {
    const extra = { unitPrice: 9.95, product: { erpProductId: 20, ean: '789' } }
    expect(erpItemsPayload([item(20, 'PICKED', 1, { ...extra, addedByPicker: true })])[0]).toMatchObject({ precoUnitario: 9.95, ean: '789' })
    expect(erpItemsPayload([item(20, 'PICKED', 1, extra)])[0]).not.toHaveProperty('precoUnitario')
  })

  it('peso real, item em falta e trocado cancelados, linhas do mesmo produto somadas', () => {
    expect(erpItemsPayload([
      item(4842, 'PICKED', 1.05),
      item(4807, 'MISSING', 0, { cutReason: 'Produto em falta' }),
      item(255, 'SUBSTITUTED', 0),
      item(10, 'PICKED', 1),
      item(10, 'PICKED', 2),
      item(null, 'PICKED', 1),
    ])).toEqual([
      { erpProductId: 4842, quantidade: 1.05, cancelado: false, motivoCorte: undefined },
      { erpProductId: 4807, quantidade: 0, cancelado: true, motivoCorte: 'Produto em falta' },
      { erpProductId: 255, quantidade: 0, cancelado: true, motivoCorte: undefined },
      { erpProductId: 10, quantidade: 3, cancelado: false, motivoCorte: undefined },
    ])
  })
})

describe('PickedItemsSyncService', () => {
  const build = (orders: Record<string, { erpItemsSync?: string; erpDav?: string | null; erpItemsSyncTries?: number }>) => {
    const rows = Object.fromEntries(Object.entries(orders).map(([id, o]) => [id, { erpItemsSync: 'PENDING', erpDav: `dav-${id}`, erpItemsSyncTries: 0, items: [item(1, 'PICKED', 1)], ...o }]))
    const prisma = {
      pickingTask: { findFirst: jest.fn().mockResolvedValue({ pickerPersonId: 'p1' }) },
      pickerPerson: { findUnique: jest.fn().mockResolvedValue({ name: 'Ana', erpCode: null }) },
      order: {
        findUnique: jest.fn(({ where }) => Promise.resolve({ ...rows[where.id] })),
        findMany: jest.fn(() => Promise.resolve(Object.keys(rows).map((id) => ({ id })))),
        update: jest.fn(({ where, data }) => Promise.resolve(Object.assign(rows[where.id], data))),
      },
    }
    const api = { updatePickedItems: jest.fn().mockResolvedValue('updated') }
    const telegram = { send: jest.fn().mockResolvedValue(true) }
    const modules = { isEnabled: jest.fn().mockResolvedValue(true) }
    return { service: new PickedItemsSyncService(prisma as never, api as never, modules as never, telegram as never), prisma, rows, api, telegram, modules }
  }

  it('manda quem separou so quando a pessoa tem codigo no ERP', async () => {
    const { service, api, prisma } = build({ a: {}, b: {}, c: {} })
    await service.sync('a')
    expect(api.updatePickedItems).toHaveBeenLastCalledWith('dav-a', expect.any(Array), undefined)
    prisma.pickerPerson.findUnique.mockResolvedValue({ name: 'Ana', erpCode: 2 })
    await service.sync('b')
    expect(api.updatePickedItems).toHaveBeenLastCalledWith('dav-b', expect.any(Array), { codigo: 2, nome: 'Ana' })
    prisma.pickingTask.findFirst.mockRejectedValue(new Error('banco'))
    expect(await service.sync('c')).toBe('sent')
  })

  it('API fora do ar: fica pendente, avisa uma vez so e confirma quando chega', async () => {
    const { service, rows, api, telegram } = build({ a: {} })
    api.updatePickedItems.mockRejectedValue(new Error('timeout of 30000ms exceeded'))
    await service.retryPending()
    expect(telegram.send).not.toHaveBeenCalled()
    await service.retryPending()
    await service.retryPending()
    expect(rows.a).toMatchObject({ erpItemsSync: 'PENDING', erpItemsSyncTries: 3 })
    expect(telegram.send).toHaveBeenCalledTimes(1)
    expect(telegram.send.mock.calls[0][0]).toContain('ainda não chegou ao caixa')

    api.updatePickedItems.mockResolvedValue('updated')
    expect(await service.retryPending()).toBe(1)
    expect(rows.a.erpItemsSync).toBe('SENT')
    expect(telegram.send.mock.calls[1][0]).toContain('chegou ao caixa')
  })

  it('cupom ja saiu (409): para de tentar e manda conferir', async () => {
    const { service, rows, api, telegram } = build({ a: {} })
    api.updatePickedItems.mockResolvedValue('already_invoiced')
    expect(await service.sync('a')).toBe('too_late')
    expect(rows.a.erpItemsSync).toBe('TOO_LATE')
    expect(telegram.send.mock.calls[0][0]).toContain('comparar o cupom')
  })

  it('sem resposta: nao repete a espera nos outros; recusado: segue para o proximo', async () => {
    const down = build({ a: {}, b: {} })
    down.api.updatePickedItems.mockRejectedValue(new Error('timeout'))
    await down.service.retryPending()
    expect(down.api.updatePickedItems).toHaveBeenCalledTimes(1)

    const refused = build({ a: {}, b: {} })
    refused.api.updatePickedItems.mockRejectedValueOnce(Object.assign(new Error('500'), { response: { status: 500 } }))
    expect(await refused.service.retryPending()).toBe(1)
    expect(refused.rows.b.erpItemsSync).toBe('SENT')
  })

  it('nao envia sem DAV, ja enviado ou duas vezes ao mesmo tempo', async () => {
    const { service, api } = build({ a: { erpDav: null }, b: { erpItemsSync: 'SENT' }, c: {} })
    expect(await service.sync('a')).toBe('skipped')
    expect(await service.sync('b')).toBe('skipped')
    expect((await Promise.all([service.sync('c'), service.sync('c')])).sort()).toEqual(['sent', 'skipped'])
    expect(api.updatePickedItems).toHaveBeenCalledTimes(1)
  })
})
