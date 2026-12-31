import { BadRequestException } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { PrismaService } from '../../common/prisma.service'
import { hideDavBeforeCashier, PickingService } from './picking.service'
import { NotificationsService } from '../notifications/notifications.service'
import { PickedItemsSyncService } from '../integrations/picked-items-sync.service'
import { IntegrationModulesService } from '../integrations/integration-modules.service'

const mockNotificationsService = {
  notifyOrderStatusChange: jest.fn().mockResolvedValue(undefined),
  notifyPickingTeamNewOrder: jest.fn().mockResolvedValue(undefined),
}

const mockPickedItemsSync = {
  sync: jest.fn().mockResolvedValue('sent'),
}

// syncOption de separacao so dispara quando 'antenorapi' esta ligado; nos testes
// fica desligado, entao o PUT /itens nunca e chamado.
const mockIntegrationModulesService = {
  isEnabled: jest.fn().mockResolvedValue(false),
}

const mockPrismaService = {
  pickerPerson: { count: jest.fn().mockResolvedValue(0) },
  brandConfig: { findUnique: jest.fn().mockResolvedValue(null) },
  pickingTask: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  pickingTaskItem: {
    update: jest.fn(),
    create: jest.fn(),
  },
  pickingBatch: {
    count: jest.fn(),
  },
  pickerPerformanceSnapshot: {
    findMany: jest.fn(),
    create: jest.fn(),
  },
  admin: { findMany: jest.fn().mockResolvedValue([]) },
  substitutionSuggestion: {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  },
  packingChecklist: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  order: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  orderItem: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    create: jest.fn(),
  },
  orderEvent: {
    findMany: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
  },
  product: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
  productMaster: {
    findFirst: jest.fn(),
  },
  productSubstitution: {
    findMany: jest.fn(),
  },
}

const baseOrder = {
  id: 'order-1',
  tenantId: 'tenant_default',
  storeId: 'store_default',
  customerId: 'customer-1',
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  fulfillmentType: 'DELIVERY',
  subtotal: 20,
  delivery: 5,
  discount: 0,
  total: 25,
  createdAt: new Date('2026-05-26T10:00:00.000Z'),
  customer: { id: 'customer-1', name: 'Cliente', whatsapp: '5511999999999' },
  items: [
    {
      id: 'order-item-1',
      tenantId: 'tenant_default',
      storeId: 'store_default',
      orderId: 'order-1',
      productId: 'prod-1',
      quantity: 2,
      unitPrice: 10,
      subtotal: 20,
      requestedQuantity: '2',
      fulfilledQuantity: '2',
      finalUnitPrice: null,
      finalSubtotal: '20',
      status: 'PENDING',
      substitutionPolicy: 'ALLOW',
      product: { id: 'prod-1', name: 'Produto 1', ean: '789', unit: 'un', isFractional: false },
    },
  ],
}

const baseTask = {
  id: 'task-1',
  tenantId: 'tenant_default',
  storeId: 'store_default',
  orderId: 'order-1',
  status: 'IN_PROGRESS',
  priority: 20,
  assignedToId: 'picker-1',
  slaDueAt: new Date('2026-05-26T11:30:00.000Z'),
  startedAt: new Date('2026-05-26T10:05:00.000Z'),
  completedAt: null,
  createdAt: new Date('2026-05-26T10:00:00.000Z'),
  updatedAt: new Date('2026-05-26T10:05:00.000Z'),
  items: [
    {
      id: 'task-item-1',
      tenantId: 'tenant_default',
      storeId: 'store_default',
      taskId: 'task-1',
      orderItemId: 'order-item-1',
      productId: 'prod-1',
      requestedQuantity: '2',
      pickedQuantity: null,
      finalWeight: null,
      status: 'PENDING',
      barcode: null,
      notes: null,
      createdAt: new Date('2026-05-26T10:00:00.000Z'),
      updatedAt: new Date('2026-05-26T10:00:00.000Z'),
    },
  ],
}

describe('PickingService', () => {
  let service: PickingService

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PickingService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: NotificationsService, useValue: mockNotificationsService },
        { provide: PickedItemsSyncService, useValue: mockPickedItemsSync },
        { provide: IntegrationModulesService, useValue: mockIntegrationModulesService },
      ],
    }).compile()

    service = module.get(PickingService)
    jest.clearAllMocks()
    mockPrismaService.order.findMany.mockResolvedValue([baseOrder])
    mockPrismaService.packingChecklist.findMany.mockResolvedValue([])
    mockPrismaService.orderEvent.create.mockResolvedValue({ id: 'event-1' })
    mockPrismaService.productMaster.findFirst.mockResolvedValue(null)
    mockPrismaService.productSubstitution.findMany.mockResolvedValue([])
    mockPrismaService.product.findMany.mockResolvedValue([])
  })

  it('creates a picking task from an eligible order and records the OMS event', async () => {
    mockPrismaService.order.findFirst.mockResolvedValue(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValue(null)
    mockPrismaService.pickingTask.create.mockResolvedValue(baseTask)
    mockPrismaService.order.update.mockResolvedValue({ ...baseOrder, status: 'PICKING_PENDING' })

    const result = await service.ensureTaskForOrder(
      'order-1',
      { tenantId: 'tenant_default', storeId: 'store_default' },
      { orderId: 'order-1', assignedToId: 'picker-1' },
      { actorType: 'ADMIN', actorId: 'admin-1' },
    )

    expect(mockPrismaService.pickingTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: 'order-1',
          assignedToId: 'picker-1',
          items: expect.objectContaining({
            create: [expect.objectContaining({ orderItemId: 'order-item-1', productId: 'prod-1' })],
          }),
        }),
      }),
    )
    expect(mockPrismaService.order.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'PICKING_PENDING' } }))
    expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'order.picking_task_created',
          actorId: 'admin-1',
        }),
      }),
    )
    expect(result.order?.id).toBe('order-1')
    // O push da equipe sai na chegada do pedido, nao aqui.
    expect(mockNotificationsService.notifyPickingTeamNewOrder).not.toHaveBeenCalled()
  })

  it('abrir o pedido nao inicia a separacao nem avisa ninguem', async () => {
    mockPrismaService.order.findFirst.mockResolvedValue(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValue(null)

    const result = await service.viewOrder('order-1', { tenantId: 'tenant_default', storeId: 'store_default' })

    expect(result).toMatchObject({ order: { id: 'order-1' }, task: null })
    expect(mockPrismaService.pickingTask.create).not.toHaveBeenCalled()
    expect(mockPrismaService.order.update).not.toHaveBeenCalled()
    expect(mockPrismaService.orderEvent.create).not.toHaveBeenCalled()
    expect(mockNotificationsService.notifyOrderStatusChange).not.toHaveBeenCalled()
  })

  describe('avisos da equipe com hora marcada', () => {
    const at = (s: string) => new Date(`2026-12-${s}:00-03:00`)
    const day = { enabled: true, windows: [{ start: '07:00', end: '20:50' }] }
    const row = { tenantId: 't', storeId: 's', status: 'CONFIRMED', paymentStatus: 'UNPAID', scheduledFor: null, _count: { items: 3 } }
    const calls = () => mockNotificationsService.notifyPickingTeamNewOrder.mock.calls.map((c: unknown[]) => [c[0], c[3]])

    beforeEach(() => {
      mockPrismaService.brandConfig.findUnique.mockResolvedValue({
        businessHours: JSON.stringify({ 0: day, 1: day, 2: day, 3: day, 4: day, 5: day, 6: day }), specialDates: null,
      })
      mockPrismaService.orderEvent.findMany.mockResolvedValue([])
    })
    afterEach(() => mockPrismaService.brandConfig.findUnique.mockResolvedValue(null))

    it('antes de abrir nao avisa nada; na abertura avisa uma vez cada pedido da noite', async () => {
      mockPrismaService.order.findMany.mockResolvedValue([
        { ...row, id: 'noite', createdAt: at('21T23:00') },
        { ...row, id: 'agendado-7h', createdAt: at('21T21:00'), scheduledFor: at('22T07:00') },
        { ...row, id: 'ja-avisado', createdAt: at('21T23:00') },
        { ...row, id: 'de-dia', createdAt: at('21T15:00') },
      ])
      mockPrismaService.orderEvent.findMany.mockResolvedValue([{ orderId: 'ja-avisado', type: 'order.picking_arrival_sent' }])

      expect(await service.sendDuePickingAlerts(at('22T06:59'))).toBe(0)
      expect(calls()).toEqual([])
      expect(await service.sendDuePickingAlerts(at('22T07:00'))).toBe(2)
      expect(calls()).toEqual([['noite', false], ['agendado-7h', false]])
    })

    it('agendado lembra 1 h antes, menos o que foi feito ja em cima da hora', async () => {
      mockPrismaService.order.findMany.mockResolvedValue([
        { ...row, id: 'cedo', createdAt: at('22T09:00'), scheduledFor: at('22T15:00') },
        { ...row, id: 'em-cima', createdAt: at('22T14:00'), scheduledFor: at('22T14:30') },
      ])
      expect(await service.sendDuePickingAlerts(at('22T14:00'))).toBe(1)
      expect(calls()).toEqual([['cedo', true]])
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ type: 'order.picking_reminder_sent', orderId: 'cedo' }) }),
      )
    })
  })

  it('updates task item, order item and totals when an item is picked', async () => {
    const pickedTaskItem = { ...baseTask.items[0], status: 'PICKED', pickedQuantity: '2' }
    const pickedOrderItem = { ...baseOrder.items[0], status: 'PICKED', fulfilledQuantity: '2', finalSubtotal: '20' }
    const recalculatedOrder = { ...baseOrder, subtotal: 20, total: 25, items: [pickedOrderItem] }

    mockPrismaService.pickingTask.findFirst
      .mockResolvedValueOnce(baseTask)
      .mockResolvedValueOnce({ ...baseTask, items: [pickedTaskItem] })
    mockPrismaService.orderItem.findFirst.mockResolvedValue(baseOrder.items[0])
    mockPrismaService.pickingTaskItem.update.mockResolvedValue(pickedTaskItem)
    mockPrismaService.orderItem.update.mockResolvedValue(pickedOrderItem)
    mockPrismaService.order.findFirst.mockResolvedValue(baseOrder)
    mockPrismaService.orderItem.findMany.mockResolvedValue([pickedOrderItem])
    mockPrismaService.order.update.mockResolvedValue(recalculatedOrder)

    const result = await service.pickItem(
      'task-1',
      'task-item-1',
      { quantity: 2, barcode: '789' },
      { tenantId: 'tenant_default', storeId: 'store_default' },
      { actorType: 'ADMIN', actorId: 'admin-1' },
    )

    expect(mockPrismaService.pickingTaskItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'task-item-1' },
        data: expect.objectContaining({ status: 'PICKED', barcode: '789' }),
      }),
    )
    expect(mockPrismaService.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-item-1' },
        // App antigo nao manda `method`: codigo informado vira BARCODE (08/10/2026).
        data: expect.objectContaining({ status: 'PICKED', pickMethod: 'BARCODE', pickedBarcode: '789' }),
      }),
    )
    expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'order.item_picked',
          payload: expect.objectContaining({ pickedQuantity: 2, barcode: '789', method: 'BARCODE' }),
        }),
      }),
    )
    expect(result.order?.total).toBe(25)
  })

  it('blocks conference with divergence when no justification is provided', async () => {
    mockPrismaService.pickingTask.findFirst.mockResolvedValue({
      ...baseTask,
      status: 'CONFERENCE_PENDING',
      items: [{ ...baseTask.items[0], status: 'PICKED', pickedQuantity: '1' }],
    })

    await expect(
      service.conferenceTask('task-1', {}, { tenantId: 'tenant_default', storeId: 'store_default' }),
    ).rejects.toThrow(BadRequestException)
    expect(mockPrismaService.packingChecklist.create).not.toHaveBeenCalled()
  })

  // JON-73 (Auditoria 360, Medium): dois separadores abrindo a mesma tarefa
  // PENDING ao mesmo tempo -- so um pode ganhar a corrida.
  describe('startTask (JON-73)', () => {
    const pendingTask = { ...baseTask, status: 'PENDING', assignedToId: null }

    it('claim atomico ganha quando o status ainda bate (nenhum concorrente venceu antes)', async () => {
      mockPrismaService.pickingTask.findFirst.mockResolvedValue(pendingTask)
      mockPrismaService.pickingTask.updateMany.mockResolvedValue({ count: 1 })
      mockPrismaService.pickingTask.findUniqueOrThrow.mockResolvedValue({ ...pendingTask, status: 'IN_PROGRESS', assignedToId: 'picker-2' })
      mockPrismaService.order.update.mockResolvedValue(baseOrder)

      const result = await service.startTask(
        'task-1',
        { tenantId: 'tenant_default', storeId: 'store_default' },
        { actorType: 'PICKER', actorId: 'picker-2' },
      )

      expect(mockPrismaService.pickingTask.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'task-1', status: 'PENDING' } }),
      )
      expect(result).toBeDefined()
    })

    it('perde a corrida quando outro separador ja mudou o status entre a leitura e o claim', async () => {
      mockPrismaService.pickingTask.findFirst.mockResolvedValue(pendingTask)
      // updateMany com where.status:'PENDING' nao acha mais a linha -- ja foi
      // reivindicada por outro separador entre a leitura e este ponto.
      mockPrismaService.pickingTask.updateMany.mockResolvedValue({ count: 0 })

      await expect(
        service.startTask(
          'task-1',
          { tenantId: 'tenant_default', storeId: 'store_default' },
          { actorType: 'PICKER', actorId: 'picker-3' },
        ),
      ).rejects.toThrow(BadRequestException)

      expect(mockPrismaService.pickingTask.findUniqueOrThrow).not.toHaveBeenCalled()
      expect(mockPrismaService.order.update).not.toHaveBeenCalled()
    })
  })

  describe('quem esta separando (30/12/2026)', () => {
    const ctx = { tenantId: 'tenant_default', storeId: 'store_default' }
    const actor = { actorType: 'PICKER', actorId: 'picker-1' }
    const ana = { id: 'p1', name: 'Ana' }

    it('iniciar grava a pessoa na tarefa e no historico', async () => {
      const task = { ...baseTask, status: 'PENDING', assignedToId: null }
      mockPrismaService.pickingTask.findFirst.mockResolvedValue(task)
      mockPrismaService.pickingTask.updateMany.mockResolvedValue({ count: 1 })
      mockPrismaService.pickingTask.findUniqueOrThrow.mockResolvedValue({ ...task, status: 'IN_PROGRESS', pickerName: 'Ana' })
      mockPrismaService.order.update.mockResolvedValue(baseOrder)
      await service.startTask('task-1', ctx, actor, ana)
      expect(mockPrismaService.pickingTask.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ pickerPersonId: 'p1', pickerName: 'Ana' }) }))
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'order.picking_started', payload: expect.objectContaining({ pickerName: 'Ana' }) }) })
    })

    const identify = async (orderStatus: string, who = actor, current: object = {}) => {
      mockPrismaService.pickingTask.update.mockClear()
      mockPrismaService.orderEvent.create.mockClear()
      mockPrismaService.pickingTask.findFirst.mockResolvedValue({ ...baseTask, ...current })
      mockPrismaService.order.findFirst.mockResolvedValue({ ...baseOrder, status: orderStatus })
      return service.identifyPicker('task-1', ana, ctx, who)
    }

    it('trocar no meio registra; repetir o mesmo nome nao', async () => {
      await identify('PICKING')
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'order.picker_identified' }) })
      await identify('PICKING', actor, { pickerPersonId: 'p1', pickerName: 'Ana' })
      expect(mockPrismaService.pickingTask.update).not.toHaveBeenCalled()
    })

    it('depois do caixa so o admin corrige', async () => {
      await expect(identify('READY_FOR_CHECKOUT')).rejects.toThrow(BadRequestException)
      await identify('COMPLETED', { actorType: 'ADMIN', actorId: 'a1' })
      expect(mockPrismaService.pickingTask.update).toHaveBeenCalledWith({ where: { id: 'task-1' }, data: { pickerPersonId: 'p1', pickerName: 'Ana' } })
    })
  })

  // JON-73: tarefa JA em separacao por outro membro nao aceita item de um
  // segundo separador (pickItem passa por ensureTaskCanReceiveItems).
  describe('ensureTaskCanReceiveItems ownership (JON-73)', () => {
    it('recusa pickItem de quem nao e o dono da tarefa IN_PROGRESS', async () => {
      mockPrismaService.pickingTask.findFirst.mockResolvedValue(baseTask) // assignedToId: 'picker-1'

      await expect(
        service.pickItem(
          'task-1',
          'task-item-1',
          { quantity: 1 },
          { tenantId: 'tenant_default', storeId: 'store_default' },
          { actorType: 'PICKER', actorId: 'picker-outro' },
        ),
      ).rejects.toThrow(BadRequestException)
    })

    it('admin continua sem restricao de posse', async () => {
      mockPrismaService.pickingTask.findFirst.mockResolvedValue(baseTask)
      mockPrismaService.orderItem.findFirst.mockResolvedValue(baseOrder.items[0])
      mockPrismaService.pickingTaskItem.update.mockResolvedValue({ ...baseTask.items[0], status: 'PICKED' })
      mockPrismaService.orderItem.update.mockResolvedValue({ ...baseOrder.items[0], status: 'PICKED' })
      mockPrismaService.order.findFirst.mockResolvedValue(baseOrder)
      mockPrismaService.orderItem.findMany.mockResolvedValue([baseOrder.items[0]])
      mockPrismaService.order.update.mockResolvedValue(baseOrder)

      await expect(
        service.pickItem(
          'task-1',
          'task-item-1',
          { quantity: 1 },
          { tenantId: 'tenant_default', storeId: 'store_default' },
          { actorType: 'ADMIN', actorId: 'admin-qualquer' },
        ),
      ).resolves.toBeDefined()
    })
  })
})

describe('lista do app e do Notificador: DAV so depois do envio ao caixa (30/12/2026)', () => {
  it.each(['CONFIRMED', 'PICKING', 'WAITING_CUSTOMER_SUBSTITUTION'])('%s esconde o numero e diz que ele existe', (status) => {
    expect(hideDavBeforeCashier({ erpDav: '102295', status })).toEqual({ hasDav: true, erpDav: null })
  })

  it('no caixa e depois, o numero vai', () => {
    expect(hideDavBeforeCashier({ erpDav: '102295', status: 'READY_FOR_CHECKOUT' }).erpDav).toBe('102295')
    expect(hideDavBeforeCashier({ erpDav: null, status: 'CONFIRMED' })).toEqual({ hasDav: false, erpDav: null })
  })
})

describe('sendToCashier fecha a tarefa (29/09/2026)', () => {
  it('tarefa em CONFERENCE_PENDING vira COMPLETED ao enviar ao caixa', async () => {
    const svc = new PickingService(mockPrismaService as never, mockNotificationsService as never, {} as never, mockIntegrationModulesService as never)
    mockPrismaService.order.findFirst.mockResolvedValueOnce(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce({ id: 'task-1', status: 'CONFERENCE_PENDING', completedAt: null, items: [{ status: 'PICKED' }] })
    mockPrismaService.order.update.mockResolvedValueOnce({ ...baseOrder, status: 'READY_FOR_CHECKOUT', erpDav: null })
    mockPrismaService.orderEvent.create.mockResolvedValueOnce({})
    mockPrismaService.pickingTask.update.mockClear()

    await svc.sendToCashier('order-1', {})

    expect(mockPrismaService.pickingTask.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'task-1' },
      data: expect.objectContaining({ status: 'COMPLETED' }),
    }))
  })

  it('sem o nome de quem separou nao vai ao caixa; com nome, vai', async () => {
    const svc = new PickingService(mockPrismaService as never, mockNotificationsService as never, {} as never, mockIntegrationModulesService as never)
    const task = { id: 'task-1', status: 'IN_PROGRESS', completedAt: null, items: [{ status: 'PICKED' }] }
    mockPrismaService.pickerPerson.count.mockResolvedValueOnce(10)
    mockPrismaService.order.findFirst.mockResolvedValueOnce(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce(task)
    mockPrismaService.pickingTask.update.mockClear()
    await expect(svc.sendToCashier('order-1', {})).rejects.toThrow('quem separou')
    expect(mockPrismaService.pickingTask.update).not.toHaveBeenCalled()

    mockPrismaService.order.findFirst.mockResolvedValueOnce(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce({ ...task, pickerName: 'Geovanna' })
    mockPrismaService.order.update.mockResolvedValueOnce({ ...baseOrder, status: 'READY_FOR_CHECKOUT', erpDav: null })
    mockPrismaService.orderEvent.create.mockResolvedValueOnce({})
    await svc.sendToCashier('order-1', {})
    expect(mockPrismaService.pickingTask.update).toHaveBeenCalled()
  })
})

// DAV 102284 (27/12/2026): o ajuste nao chegou ao ERP e ninguem soube.
describe('sendToCashier leva o ajuste ao ERP (28/12/2026)', () => {
  const send = async (outcome: 'sent' | 'too_late' | 'offline' | Error) => {
    const sync = { sync: outcome instanceof Error ? jest.fn().mockRejectedValue(outcome) : jest.fn().mockResolvedValue(outcome) }
    const svc = new PickingService(mockPrismaService as never, mockNotificationsService as never, sync as never, { isEnabled: jest.fn().mockResolvedValue(true) } as never)
    mockPrismaService.order.findFirst.mockResolvedValueOnce(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce({ id: 'task-1', status: 'IN_PROGRESS', completedAt: null, items: [{ status: 'PICKED' }] })
    mockPrismaService.order.update.mockClear()
    mockPrismaService.order.update.mockResolvedValueOnce({ ...baseOrder, status: 'READY_FOR_CHECKOUT', erpDav: '102284' })
    mockPrismaService.orderEvent.create.mockResolvedValueOnce({})
    return svc.sendToCashier('order-1', {})
  }

  it.each([
    ['sent', 'SENT'],
    ['too_late', 'TOO_LATE'],
    ['offline', 'PENDING'],
  ] as const)('%s: o app recebe %s', async (outcome, state) => {
    await expect(send(outcome)).resolves.toMatchObject({ erpItemsSync: state })
  })

  it('a pendencia e gravada junto com o status, antes de tentar', async () => {
    await expect(send(new Error('caiu'))).resolves.toMatchObject({ erpItemsSync: 'PENDING' })
    expect(mockPrismaService.order.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'READY_FOR_CHECKOUT', erpItemsSync: 'PENDING', erpItemsSyncTries: 0 }),
    }))
  })
})

describe('item em falta sai do total na hora (28/12/2026)', () => {
  it('ultimo item mexido e o que faltou: total 72,48, e nao 82,46', async () => {
    const svc = Object.create(PickingService.prototype) as any
    const items = [{ status: 'PICKED', finalSubtotal: 72.48, subtotal: 71.39 }, { id: 'oi2', status: 'ACTIVE', finalSubtotal: 9.98, subtotal: 9.98 }]
    const update = jest.fn(({ data }) => Promise.resolve(data))
    svc.prisma = {
      pickingTaskItem: { update: jest.fn() },
      orderItem: { update: jest.fn(({ data }) => Object.assign(items[1], { status: data.status, finalSubtotal: 0 })), findMany: jest.fn().mockResolvedValue(items) },
      order: { update },
    }
    svc.ensureTaskCanReceiveItems = jest.fn().mockResolvedValue({ id: 't1', orderId: 'o1' })
    svc.getTaskItem = jest.fn().mockReturnValue({ id: 'ti2', orderItemId: 'oi2' })
    svc.findOrderItemForTask = jest.fn().mockResolvedValue({ id: 'oi2', substitutionPolicy: 'DENY' })
    svc.findOrderForPicking = jest.fn().mockResolvedValue({ id: 'o1', delivery: 0, discount: 0 })
    svc.syncSubstitutionStatus = jest.fn()
    svc.recordOrderEvent = jest.fn()
    svc.findTask = jest.fn()
    await svc.markItemMissing('t1', 'ti2', { reason: 'Produto em falta' }, {})
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { subtotal: 72.48, total: 72.48 } }))
  })
})

describe('troca sugerida antes do caixa (08/10/2026)', () => {
  const svc = () => new PickingService(mockPrismaService as never, mockNotificationsService as never, {} as never, mockIntegrationModulesService as never)
  const prepare = (suggestions: Array<{ sentAt: Date | null }>) => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce(baseOrder)
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce({ id: 'task-1', status: 'IN_PROGRESS', completedAt: null, items: [{ status: 'MISSING' }] })
    mockPrismaService.substitutionSuggestion.findMany.mockResolvedValueOnce(suggestions.map((s, i) => ({ id: `s${i}`, status: 'PENDING', ...s })))
  }

  it('troca sugerida e nao enviada barra o envio ao caixa', async () => {
    prepare([{ sentAt: null }])
    await expect(svc().sendToCashier('order-1', {})).rejects.toThrow('não foi enviada ao cliente')
  })

  it('troca enviada ha 5 min barra com o tempo que falta', async () => {
    prepare([{ sentAt: new Date(Date.now() - 5 * 60000) }])
    await expect(svc().sendToCashier('order-1', {})).rejects.toThrow('faltam 10 min')
  })

  it('passou dos 15 min: a troca expira e o pedido segue para o caixa', async () => {
    prepare([{ sentAt: new Date(Date.now() - 16 * 60000) }])
    mockPrismaService.substitutionSuggestion.updateMany.mockResolvedValueOnce({ count: 1 })
    mockPrismaService.order.findFirst.mockResolvedValue(baseOrder)
    mockPrismaService.order.update.mockResolvedValueOnce({ ...baseOrder, status: 'READY_FOR_CHECKOUT', erpDav: null })
    await svc().sendToCashier('order-1', {})
    expect(mockPrismaService.substitutionSuggestion.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'EXPIRED', decidedBy: 'SYSTEM' }),
    }))
  })
})

describe('o cliente escolhe as trocas pelo site (08/10/2026)', () => {
  const notifications = { ...mockNotificationsService, notifyPickingTeamSubstitutionAnswer: jest.fn().mockResolvedValue(undefined) }
  const svc = () => new PickingService(mockPrismaService as never, notifications as never, {} as never, mockIntegrationModulesService as never)

  it('pedido de outro cliente: nao encontrado', async () => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce({ id: 'order-1', customerId: 'outro', erpDav: '1', status: 'WAITING_CUSTOMER_SUBSTITUTION' })
    await expect(svc().decideSuggestionsAsCustomer('order-1', 'customer-1', [{ id: 's0', accept: true }], {})).rejects.toThrow('Pedido não encontrado')
  })

  it('prazo vencido: avisa que seguiu sem as trocas', async () => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce({ id: 'order-1', customerId: 'customer-1', erpDav: '1', status: 'PICKING' })
    mockPrismaService.substitutionSuggestion.findMany.mockResolvedValueOnce([{ id: 's0', status: 'EXPIRED', sentAt: new Date() }])
    await expect(svc().decideSuggestionsAsCustomer('order-1', 'customer-1', [{ id: 's0', accept: true }], {})).rejects.toThrow('prazo para responder passou')
  })

  it('decide como CUSTOMER, na mesma sugestao do separador, e avisa a separacao', async () => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce({ id: 'order-1', customerId: 'customer-1', erpDav: '102130', status: 'WAITING_CUSTOMER_SUBSTITUTION' })
    mockPrismaService.substitutionSuggestion.findMany.mockResolvedValueOnce([{ id: 's0', status: 'PENDING', sentAt: new Date() }])
    const service = svc()
    const decide = jest.spyOn(service, 'decideSuggestion').mockResolvedValue({} as never)
    await expect(service.decideSuggestionsAsCustomer('order-1', 'customer-1', [{ id: 's0', accept: false }], {})).resolves.toEqual({ accepted: 0, rejected: 1 })
    expect(decide).toHaveBeenCalledWith('s0', false, {}, { actorType: 'CUSTOMER', actorId: 'customer-1' }, 'CUSTOMER')
    expect(notifications.notifyPickingTeamSubstitutionAnswer).toHaveBeenCalledWith('order-1', '102130', 0, 1)
  })
})

describe('sendSuggestions: total da mensagem de troca (21/10/2026)', () => {
  const svc = () => new PickingService(mockPrismaService as never, mockNotificationsService as never, {} as never, mockIntegrationModulesService as never)

  // Pedido: item 1 separado (R$ 50) + item 2 faltou (R$ 20), trocado por
  // sugestao de R$ 25. "Sem a troca" tem que descontar o item que faltou
  // (50), e "com a troca" tem que descontar o original e somar o substituto
  // (75) -- nao usar order.total cru, que ainda inclui o item faltante pelo
  // preco original.
  const orderWithMissingItem = {
    id: 'order-1',
    tenantId: 'tenant_default',
    storeId: 'store_default',
    customerId: 'customer-1',
    status: 'PICKING',
    erpDav: null,
    total: 70,
    customer: { id: 'customer-1', name: 'Cliente', whatsapp: '5511999999999' },
    items: [
      {
        id: 'order-item-1',
        status: 'PICKED',
        subtotal: 50,
        product: { id: 'prod-1', name: 'Produto 1', unit: 'un', isFractional: false },
      },
      {
        id: 'order-item-2',
        status: 'MISSING',
        subtotal: 20,
        product: { id: 'prod-2', name: 'Produto 2', unit: 'un', isFractional: false },
      },
    ],
  }

  it('desconta o item faltante do total, em vez de somar o substituto por cima do total cheio', async () => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce(orderWithMissingItem)
    mockPrismaService.substitutionSuggestion.findMany
      .mockResolvedValueOnce([{ id: 's0', orderItemId: 'order-item-2', productId: 'prod-sub', quantity: 1, unitPrice: 25, sentAt: null }])
      .mockResolvedValueOnce([])
    mockPrismaService.product.findMany.mockResolvedValueOnce([{ id: 'prod-sub', name: 'Produto Substituto', unit: 'un', isFractional: false }])
    mockPrismaService.order.findUnique.mockResolvedValueOnce({ status: 'PICKING' })
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce(null)

    const service = svc()
    jest.spyOn(service as never, 'findTaskByOrder').mockResolvedValue({} as never)

    const result = await service.sendSuggestions('order-1', {})

    expect(result.message).toContain('Sem a troca, fica em R$ 50,00')
    expect(result.message).toContain('Com a troca, o pedido fica em R$ 75,00')
  })

  // Pedido 102177 (05/11/2026): o item faltou e depois outro foi separado, o
  // que recalculou order.total SEM o faltante. Descontar o original de novo
  // dava R$ 50,84 / R$ 72,74 em vez de R$ 75,74 / R$ 97,64.
  it('nao desconta duas vezes quando order.total ja exclui o item faltante', async () => {
    mockPrismaService.order.findFirst.mockResolvedValueOnce({
      ...orderWithMissingItem,
      total: 50,
      items: [
        { id: 'order-item-1', status: 'PICKED', subtotal: 50, finalSubtotal: 50, product: { id: 'prod-1', name: 'Produto 1', unit: 'un', isFractional: false } },
        { id: 'order-item-2', status: 'MISSING', subtotal: 20, finalSubtotal: 0, product: { id: 'prod-2', name: 'Produto 2', unit: 'un', isFractional: false } },
      ],
    })
    mockPrismaService.substitutionSuggestion.findMany
      .mockResolvedValueOnce([{ id: 's0', orderItemId: 'order-item-2', productId: 'prod-sub', quantity: 1, unitPrice: 25, sentAt: null }])
      .mockResolvedValueOnce([])
    mockPrismaService.product.findMany.mockResolvedValueOnce([{ id: 'prod-sub', name: 'Produto Substituto', unit: 'un', isFractional: false }])
    mockPrismaService.order.findUnique.mockResolvedValueOnce({ status: 'PICKING' })
    mockPrismaService.pickingTask.findFirst.mockResolvedValueOnce(null)

    const service = svc()
    jest.spyOn(service as never, 'findTaskByOrder').mockResolvedValue({} as never)

    const result = await service.sendSuggestions('order-1', {})

    expect(result.message).toContain('Sem a troca, fica em R$ 50,00')
    expect(result.message).toContain('Com a troca, o pedido fica em R$ 75,00')
  })
})
