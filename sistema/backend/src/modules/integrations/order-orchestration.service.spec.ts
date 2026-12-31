import { Test, TestingModule } from '@nestjs/testing'
import { PrismaService } from '../../common/prisma.service'
import { InternalOrderContract } from './dto/order-contract.dto'
import { OrderOrchestrationService } from './order-orchestration.service'
import { SolidcomERPService } from './solidcom-erp.service'
import { IntegrationModulesService } from './integration-modules.service'
import { NotificationsService } from '../notifications/notifications.service'
import {
  AntenorApiService,
  OrderAlreadyInvoicedError,
  OrderNotFoundInErpError,
} from './antenor-api.service'

const mockSolidcomERPService = {
  syncOrder: jest.fn(),
  cancelOrder: jest.fn(),
  getOrder: jest.fn(),
  getOrdersByPeriod: jest.fn(),
}

const mockPrismaService = {
  auditLog: {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
  order: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  orderEvent: {
    create: jest.fn(),
    findFirst: jest.fn().mockResolvedValue(null),
  },
}
const mockAntenorApiService = {
  cancelOrder: jest.fn(),
  getOrderStatus: jest.fn(),
  getInvoicedItems: jest.fn(),
  createOrder: jest.fn(),
  isConfigured: jest.fn().mockReturnValue(true),
}

// O mock precisa saber QUAL modulo esta sendo perguntado. Antes respondia
// `true` pra tudo; com dois conectores de ERP isso faria todo teste do
// caminho legado cair no conector novo sem ninguem notar.
const mockIntegrationModulesService = {
  isEnabled: jest.fn(async (key: string) => key !== 'antenorapi'),
}

describe('OrderOrchestrationService', () => {
  let service: OrderOrchestrationService

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderOrchestrationService,
        { provide: SolidcomERPService, useValue: mockSolidcomERPService },
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: IntegrationModulesService, useValue: mockIntegrationModulesService },
        { provide: AntenorApiService, useValue: mockAntenorApiService },
        // Injetado pelo gatilho de faturamento (markInvoiced avisa o cliente
        // quando o PDV fecha a venda).
        { provide: NotificationsService, useValue: { notifyOrderStatusChange: jest.fn() } },
      ],
    }).compile()

    service = module.get<OrderOrchestrationService>(OrderOrchestrationService)
  })

  afterEach(() => {
    mockIntegrationModulesService.isEnabled.mockImplementation(
      async (key: string) => key !== 'antenorapi',
    )
    jest.clearAllMocks()
  })

  it('deve mapear etiqueta de balanca para quantidade/cdProduto e enviar ao ERP', async () => {
    const payload: InternalOrderContract = {
      orderId: 'order-12345678',
      customerId: 'cust-1',
      status: 'PENDING',
      paymentMethod: 'PIX',
      paymentStatus: 'PENDING',
      subtotal: 24.93,
      delivery: 0,
      discount: 0,
      total: 24.93,
      notes: null,
      customer: {
        id: 'cust-1',
        cpf: '23715771704',
        name: 'BALCAO',
        whatsapp: '5511999999999',
        email: null,
      },
      items: [
        {
          productId: 'prod-516',
          productName: 'Produto fracionado',
          ean: '1896',
          quantity: 1,
          unitPrice: 24.9,
          subtotal: 24.93,
          scannedCode: '2000516024932',
        },
      ],
    }

    mockSolidcomERPService.syncOrder.mockResolvedValue(undefined)
    mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

    await service.syncCreatedOrder(payload)

    expect(mockSolidcomERPService.syncOrder).toHaveBeenCalledWith(
      'order-12345678',
      expect.objectContaining({
        codEcom: 19,
        dav: 0,
        itens: [
          expect.objectContaining({
            cdProduto: 516,
            quantidade: 1.001,
            valorUnitario: 24.9,
          }),
        ],
      }),
    )
    expect(mockPrismaService.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
          entity: 'ORDER_SYNC_SOLIDCOM',
          entityId: 'order-12345678',
        }),
      }),
    )
  })

  it('deve gerar numero que cabe em int32 e e estavel para o mesmo pedido', async () => {
    // O PutCancelamentoPedido do ERP recebe cdPedido como int32: numero maior
    // gera pedido que nunca da pra cancelar pela API. E precisa ser estavel,
    // porque eles deduplicam por numero no reprocesso. Ver CLAUDE.md.
    const base: InternalOrderContract = {
      orderId: 'order_a851ab96-e8f1-44da-8bb8-a7b1cdbca339',
      customerId: 'cust-1',
      status: 'PENDING',
      paymentMethod: 'CASH',
      paymentStatus: 'UNPAID',
      subtotal: 10,
      delivery: 0,
      discount: 0,
      total: 10,
      notes: null,
      customer: { id: 'cust-1', cpf: '23715771704', name: 'Cliente', whatsapp: '5511999999999', email: null },
      items: [],
    }

    mockSolidcomERPService.syncOrder.mockResolvedValue(undefined)
    mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

    await service.syncCreatedOrder(base)
    await service.syncCreatedOrder(base)

    const numeros = mockSolidcomERPService.syncOrder.mock.calls.map((call: any[]) => call[1].numero)
    expect(numeros[0]).toBe(numeros[1])
    expect(numeros[0]).toBeGreaterThan(0)
    expect(numeros[0]).toBeLessThanOrEqual(2147483647)
    expect(Number.isInteger(numeros[0])).toBe(true)
  })

  it('deve enviar pedido de retirada ao ERP com retiraNaLoja ativo', async () => {
    const payload: InternalOrderContract = {
      orderId: 'order-pickup',
      customerId: 'cust-1',
      fulfillmentType: 'PICKUP',
      status: 'READY_FOR_PICKUP',
      paymentMethod: 'PIX',
      paymentStatus: 'PAID',
      subtotal: 30,
      delivery: 0,
      discount: 0,
      total: 30,
      notes: null,
      customer: {
        id: 'cust-1',
        cpf: '23715771704',
        name: 'Cliente Retirada',
        whatsapp: '5511999999999',
        email: null,
      },
      items: [],
    }

    mockSolidcomERPService.syncOrder.mockResolvedValue(undefined)
    mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

    await service.syncCreatedOrder(payload)

    expect(mockSolidcomERPService.syncOrder).toHaveBeenCalledWith(
      'order-pickup',
      expect.objectContaining({
        retiraNaLoja: true,
        valorFrete: 0,
      }),
    )
  })

  it('deve reprocessar remontando o pedido do estado atual, com obs e endereco preenchidos', async () => {
    // O ERP estoura NullReferenceException se `obs` ou `cliente.endereco`
    // vierem nulos, e o retry costumava reenviar o payload ja falho -- o
    // pedido ficava preso repetindo o mesmo erro. Ver CLAUDE.md.
    mockPrismaService.order.findUnique.mockResolvedValue({
      id: 'order-12345678',
      customerId: 'cust-1',
      status: 'PENDING',
      paymentMethod: 'CASH',
      subtotal: 24.93,
      delivery: 0,
      discount: 0,
      total: 24.93,
      notes: 'Entregar rapido',
      addressSnapshot: {
        street: 'Estrada Uniao e Industria',
        number: '22117',
        complement: null,
        neighborhood: 'Sete Casas',
        city: 'Petropolis',
        state: 'RJ',
        zipCode: '25750-222',
      },
      customer: {
        id: 'cust-1',
        cpf: '23715771704',
        name: 'Cliente Teste',
        whatsapp: '5511999999999',
        email: null,
      },
      items: [],
    })

    mockSolidcomERPService.syncOrder.mockResolvedValue(undefined)
    mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-success' })

    const result = await service.retryOrderSync('order-12345678')

    expect(result).toEqual({ orderId: 'order-12345678', retried: true, success: true })
    expect(mockSolidcomERPService.syncOrder).toHaveBeenCalledWith(
      'order-12345678',
      expect.objectContaining({
        codEcom: 19,
        obs: 'Entregar rapido / FRETE GRÁTIS / Pgto: Dinheiro',
        cliente: expect.objectContaining({
          endereco: {
            logradouro: 'Estrada Uniao e Industria',
            numero: '22117',
            complemento: '',
            bairro: 'Sete Casas',
            cidade: 'Petropolis',
            cep: '25750222',
            estado: 'RJ',
          },
        }),
      }),
    )
  })

  it('deve retornar contrato interno normalizado e preview ERP de um pedido existente', async () => {
    mockPrismaService.auditLog.findFirst.mockResolvedValueOnce(null)
    mockPrismaService.order.findUnique.mockResolvedValue({
      id: 'order-12345678',
      customerId: 'cust-1',
      status: 'PENDING',
      paymentMethod: 'PIX',
      subtotal: 24.93,
      delivery: 0,
      discount: 0,
      total: 24.93,
      notes: 'Entregar rapido',
      customer: {
        id: 'cust-1',
        cpf: '23715771704',
        name: 'Cliente Teste',
        whatsapp: '5511999999999',
        email: 'cliente@teste.com',
      },
      items: [
        {
          productId: 'prod-516',
          quantity: 1,
          unitPrice: 24.93,
          subtotal: 24.93,
          product: {
            name: 'Produto fracionado',
            ean: '1896',
          },
        },
      ],
    })

    const result = await service.getOrderContract('order-12345678')

    expect(result).toEqual(
      expect.objectContaining({
        found: true,
        orderId: 'order-12345678',
        contract: expect.objectContaining({
          orderId: 'order-12345678',
          customerId: 'cust-1',
          items: [
            expect.objectContaining({
              productId: 'prod-516',
              productName: 'Produto fracionado',
              ean: '1896',
            }),
          ],
        }),
        externalPreview: expect.objectContaining({
          codEcom: 19,
          itens: [expect.objectContaining({ nmProduto: 'Produto fracionado' })],
        }),
      }),
    )
  })

  it('deve preferir snapshot historico do contrato ao consultar introspecao do pedido', async () => {
    mockPrismaService.auditLog.findFirst.mockResolvedValue({
      id: 'snapshot-1',
      changes: JSON.stringify({
        contract: {
          orderId: 'order-999',
          customerId: 'cust-9',
          status: 'PENDING',
          paymentMethod: 'PIX',
          subtotal: 15,
          delivery: 5,
          discount: 0,
          total: 20,
          notes: 'snapshot',
          customer: {
            id: 'cust-9',
            cpf: '12345678900',
            name: 'Cliente Snapshot',
            whatsapp: '5511888888888',
            email: null,
          },
          items: [
            {
              productId: 'prod-1',
              productName: 'Produto Snapshot',
              ean: '100',
              quantity: 2,
              unitPrice: 7.5,
              subtotal: 15,
              scannedCode: null,
            },
          ],
        },
        externalPreview: {
          cnpj: 5147995000131,
          numero: 999,
          data: new Date().toISOString(),
          codEcom: 19,
          dav: 0,
          valorFrete: 5,
          valorDesconto: 0,
          retiraNaLoja: false,
          ecommerceSolidcon: true,
          ecommerceSolidconStatus: 1,
          referencia: 'PDV-999',
          cliente: { cpf: 12345678900, nome: 'Cliente Snapshot' },
          itens: [],
        },
      }),
    })

    const result = await service.getOrderContract('order-999')

    expect(result).toEqual(
      expect.objectContaining({
        found: true,
        orderId: 'order-999',
        source: 'snapshot',
        contract: expect.objectContaining({
          customerId: 'cust-9',
          notes: 'snapshot',
        }),
        externalPreview: expect.objectContaining({
          codEcom: 19,
          valorFrete: 5,
        }),
      }),
    )
    expect(mockPrismaService.order.findUnique).not.toHaveBeenCalled()
  })

  it('deve listar snapshots historicos do contrato por pedido', async () => {
    mockPrismaService.auditLog.findMany.mockResolvedValue([
      {
        id: 'log-1',
        action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
        createdAt: new Date('2026-04-19T10:00:00.000Z'),
        changes: JSON.stringify({
          contract: {
            orderId: 'order-1',
            customerId: 'cust-1',
            status: 'PENDING',
            paymentMethod: 'PIX',
            subtotal: 10,
            delivery: 0,
            discount: 0,
            total: 10,
            notes: null,
            customer: { id: 'cust-1', cpf: null, name: 'Cliente', whatsapp: '5511', email: null },
            items: [],
          },
          externalPreview: { numero: 123, codEcom: 19 },
        }),
      },
    ])

    const result = await service.listOrderContractSnapshots('order-1', 10)

    expect(result.total).toBe(1)
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT',
        externalOrderNumber: 123,
      }),
    )
  })

  it('deve sincronizar cancelamento usando numero externo do snapshot historico', async () => {
    mockPrismaService.auditLog.findFirst.mockResolvedValue({
      id: 'snapshot-order',
      changes: JSON.stringify({
        externalPreview: {
          numero: 456789,
        },
      }),
    })
    mockSolidcomERPService.cancelOrder.mockResolvedValue(undefined)
    mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-cancel' })

    await service.syncCancelledOrder(
      {
        orderId: 'order-cancel',
        customerId: 'cust-1',
        status: 'CANCELLED',
        paymentMethod: 'PIX',
        paymentStatus: 'PENDING',
        subtotal: 10,
        delivery: 0,
        discount: 0,
        total: 10,
        notes: null,
        customer: { id: 'cust-1', cpf: null, name: 'Cliente', whatsapp: '5511', email: null },
        items: [],
      },
      'Cliente desistiu',
    )

    expect(mockSolidcomERPService.cancelOrder).toHaveBeenCalledWith(456789, 'Cliente desistiu')
    expect(mockPrismaService.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'INTERNAL_ORDER_CANCELLATION_SNAPSHOT',
          entityId: 'order-cancel',
        }),
      }),
    )
  })

  it('deve consultar pedido remoto no ERP a partir do numero externo do snapshot', async () => {
    mockPrismaService.auditLog.findFirst.mockResolvedValue({
      id: 'snapshot-order',
      changes: JSON.stringify({
        externalPreview: {
          numero: 654321,
        },
      }),
    })
    mockSolidcomERPService.getOrder.mockResolvedValue({ numero: 654321, status: 'PROCESSING' })

    const result = await service.getRemoteOrder('order-remote')

    expect(mockSolidcomERPService.getOrder).toHaveBeenCalledWith(654321)
    expect(result).toEqual({
      found: true,
      orderId: 'order-remote',
      externalOrderNumber: 654321,
      remoteOrder: { numero: 654321, status: 'PROCESSING' },
    })
  })

  it('deve reconciliar pedidos por periodo cruzando ERP com snapshots internos', async () => {
    mockSolidcomERPService.getOrdersByPeriod.mockResolvedValue([
      { numero: 111, status: 'OK' },
      { numero: 999, status: 'OK' },
    ])

    mockPrismaService.auditLog.findMany.mockResolvedValue([
      {
        id: 'snap-1',
        entityId: 'order-aaa',
        createdAt: new Date('2026-04-18T10:00:00Z'),
        changes: JSON.stringify({ externalPreview: { numero: 111 } }),
      },
      {
        id: 'snap-2',
        entityId: 'order-bbb',
        createdAt: new Date('2026-04-18T11:00:00Z'),
        changes: JSON.stringify({ externalPreview: { numero: 777 } }),
      },
    ])

    const result = await service.reconcileOrdersByPeriod('2026-04-18', '2026-04-19')

    expect(result.summary.matched).toBe(1)
    expect(result.summary.localOnly).toBe(1)
    expect(result.summary.remoteOnly).toBe(1)
    expect(result.summary.total).toBe(3)

    const matched = result.items.find((i) => i.status === 'matched')
    expect(matched?.orderId).toBe('order-aaa')
    expect(matched?.externalOrderNumber).toBe(111)

    const localOnly = result.items.find((i) => i.status === 'local_only')
    expect(localOnly?.orderId).toBe('order-bbb')

    const remoteOnly = result.items.find((i) => i.status === 'remote_only')
    expect(remoteOnly?.externalOrderNumber).toBe(999)
  })

  describe('syncCancelledOrder via AntenorApi', () => {
    const pedido = {
      orderId: 'order-cancel-antenor',
      customerId: 'cust-1',
      status: 'CANCELLED',
      paymentMethod: 'PIX',
      paymentStatus: 'PENDING',
      subtotal: 10,
      delivery: 0,
      discount: 0,
      total: 10,
      notes: null,
      customer: { id: 'cust-1', cpf: null, name: 'Cliente', whatsapp: '5511', email: null },
      items: [],
    } as unknown as InternalOrderContract

    const eventosGravados = () =>
      mockPrismaService.auditLog.create.mock.calls.map((c: any[]) => c[0]?.data?.action)

    beforeEach(() => {
      // Conector novo ligado, legado desligado.
      mockIntegrationModulesService.isEnabled.mockImplementation(
        async (key: string) => key === 'antenorapi',
      )
      mockPrismaService.auditLog.findFirst.mockResolvedValue({
        id: 'snapshot-order',
        changes: JSON.stringify({ externalPreview: { numero: 619376003 } }),
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-cancel' })
    })

    it('cancela pelo nosso numero e nao toca no conector legado', async () => {
      mockAntenorApiService.cancelOrder.mockResolvedValue(undefined)

      await service.syncCancelledOrder(pedido, 'Cliente desistiu')

      expect(mockAntenorApiService.cancelOrder).toHaveBeenCalledWith(619376003, 'Cliente desistiu')
      // A PutCancelamentoPedido do Solidcom nunca cancelou nada (int32 estoura
      // com nosso numero de 12 digitos). Chamar os dois duplicaria a tentativa
      // e mascararia a falha do novo com o erro conhecido do velho.
      expect(mockSolidcomERPService.cancelOrder).not.toHaveBeenCalled()
      expect(eventosGravados()).toContain('CANCEL_ORDER_SUCCESS')
    })

    it('pedido ja faturado: registra a recusa e NAO enfileira retentativa', async () => {
      mockAntenorApiService.cancelOrder.mockRejectedValue(
        new OrderAlreadyInvoicedError('619376003'),
      )

      await service.syncCancelledOrder(pedido, 'Cliente desistiu')

      expect(eventosGravados()).toContain('CANCEL_ORDER_REFUSED_ALREADY_INVOICED')
      // O 409 esta CERTO -- cancelar geraria furo fiscal. Repetir amanha daria
      // 409 de novo, pra sempre. Enfileirar aqui seria transformar uma regra de
      // negocio funcionando numa fila que nunca esvazia.
    })

    it('pedido inexistente no ERP: encerra sem erro e sem retentativa', async () => {
      mockAntenorApiService.cancelOrder.mockRejectedValue(
        new OrderNotFoundInErpError('619376003'),
      )

      await service.syncCancelledOrder(pedido, 'Cliente desistiu')

      expect(eventosGravados()).toContain('CANCEL_ORDER_SKIPPED_NOT_IN_ERP')
    })

    it('falha de rede: registra CANCEL_ORDER_FAILED (a tela Integracoes mostra e repete)', async () => {
      mockAntenorApiService.cancelOrder.mockRejectedValue(new Error('ECONNREFUSED'))

      await service.syncCancelledOrder(pedido, 'Cliente desistiu')

      expect(eventosGravados()).toContain('CANCEL_ORDER_FAILED')
    })

    it('nenhum conector ligado: nao tenta cancelar em lugar nenhum', async () => {
      mockIntegrationModulesService.isEnabled.mockResolvedValue(false)

      await service.syncCancelledOrder(pedido, 'Cliente desistiu')

      expect(mockAntenorApiService.cancelOrder).not.toHaveBeenCalled()
      expect(mockSolidcomERPService.cancelOrder).not.toHaveBeenCalled()
      expect(eventosGravados()).toContain('CANCEL_ORDER_SKIPPED_MODULE_DISABLED')
    })
  })


  describe('markCancelledInErp (cancelamento originado no PDV)', () => {
    const notificar = jest.fn()

    beforeEach(() => {
      mockPrismaService.orderEvent.create.mockResolvedValue({})
      mockPrismaService.order.update.mockResolvedValue({})
      mockPrismaService.order.findFirst.mockReset()
      notificar.mockReset()
      ;(service as unknown as { notificationsService: unknown }).notificationsService = {
        notifyOrderStatusChange: notificar,
      }
    })

    const eventosGravados = () =>
      mockPrismaService.auditLog.create.mock.calls.map((c: any[]) => c[0]?.data?.action)

    it('cancela o pedido aqui e avisa o cliente', async () => {
      mockPrismaService.order.findFirst.mockResolvedValue({
        id: 'ord-1',
        status: 'READY_FOR_CHECKOUT',
        erpDav: '102072',
      })
      notificar.mockResolvedValue(undefined)

      const r = await service.markCancelledInErp(undefined, 'ord-1', {
        motivo: 'Cliente desistiu no caixa',
      })

      expect(r).toEqual({ orderId: 'ord-1', status: 'CANCELLED', jaEstava: false })
      expect(mockPrismaService.order.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'CANCELLED' } }),
      )
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: 'order.cancelled_in_erp' }),
        }),
      )
      expect(notificar).toHaveBeenCalledWith('ord-1', 'CANCELLED')
    })

    it('pedido JA ENTREGUE: registra divergencia e nao mexe no estado', async () => {
      mockPrismaService.order.findFirst.mockResolvedValue({
        id: 'ord-2',
        status: 'DELIVERED',
        erpDav: '102060',
      })

      const r = await service.markCancelledInErp(undefined, 'ord-2', {})

      // A mercadoria saiu e o cliente recebeu. Cancelar reescreveria o
      // historico dele para algo que nao aconteceu.
      expect(r).toEqual({ orderId: 'ord-2', status: 'DELIVERED', divergencia: true })
      expect(mockPrismaService.order.update).not.toHaveBeenCalled()
      expect(notificar).not.toHaveBeenCalled()
      expect(eventosGravados()).toContain('ERP_CANCEL_DIVERGENCE_ORDER_ALREADY_DELIVERED')
    })

    it('idempotente: pedido ja cancelado nao notifica de novo', async () => {
      mockPrismaService.order.findFirst.mockResolvedValue({
        id: 'ord-3',
        status: 'CANCELLED',
        erpDav: '102072',
      })

      const r = await service.markCancelledInErp(undefined, 'ord-3', {})

      expect(r).toEqual({ orderId: 'ord-3', status: 'CANCELLED', jaEstava: true })
      expect(mockPrismaService.order.update).not.toHaveBeenCalled()
      // O agente reprocessa a mesma janela varias vezes. Sem esta guarda, o
      // cliente receberia "seu pedido foi cancelado" a cada passada.
      expect(notificar).not.toHaveBeenCalled()
    })

    it('falha de push nao impede o cancelamento de ser gravado', async () => {
      mockPrismaService.order.findFirst.mockResolvedValue({
        id: 'ord-4',
        status: 'READY_FOR_CHECKOUT',
        erpDav: '102072',
      })
      notificar.mockRejectedValue(new Error('push falhou'))

      await expect(service.markCancelledInErp(undefined, 'ord-4', {})).resolves.toEqual(
        expect.objectContaining({ status: 'CANCELLED' }),
      )
      expect(mockPrismaService.order.update).toHaveBeenCalled()
    })
  })

  describe('syncCreatedOrder via AntenorApi (JON-17, cutover)', () => {
    const pickupPayload: InternalOrderContract = {
      orderId: 'order-pickup-1',
      customerId: 'cust-1',
      fulfillmentType: 'PICKUP',
      status: 'PENDING',
      paymentMethod: 'PIX',
      paymentStatus: 'PENDING',
      subtotal: 37.9,
      delivery: 0,
      discount: 0,
      total: 37.9,
      notes: null,
      customer: { id: 'cust-1', cpf: '14200744740', name: 'Jonathan Oliveira', whatsapp: '24992326277', email: null },
      items: [
        { productId: 'prod-1', erpProductId: 30039, productName: 'Arroz', ean: '602883849181', quantity: 1, unitPrice: 37.9, subtotal: 37.9 },
      ],
    }

    beforeEach(() => {
      mockIntegrationModulesService.isEnabled.mockImplementation(async (key: string) => key === 'antenorapi')
    })

    it('quando antenorapi esta ligada, usa ela em vez do Solidcom', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2080', numeroDAV: '102078', cdEcomPedido: '999', valorTotal: 37.9, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder(pickupPayload)

      expect(mockAntenorApiService.createOrder).toHaveBeenCalled()
      expect(mockSolidcomERPService.syncOrder).not.toHaveBeenCalled()
    })

    it('retirada na loja: NAO manda a chave `endereco` (a API rejeita null com 400, confirmado ao vivo em 10/09/2026)', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2080', numeroDAV: '102078', cdEcomPedido: '999', valorTotal: 37.9, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder(pickupPayload)

      const enviado = mockAntenorApiService.createOrder.mock.calls[0][0]
      // `undefined` no objeto JS -- e o JSON.stringify (Axios) que remove a
      // chave de fato na hora de serializar pro HTTP, confirmado ao vivo.
      expect(enviado.cliente.endereco).toBeUndefined()
      expect(JSON.stringify(enviado)).not.toContain('"endereco"')
    })

    it('v1.9.0 (AEF-031/JON-106): manda hrCombinada e retiraNaLoja -- regressao da migracao que deixava "Hora Combinada" vazia no PDV', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2080', numeroDAV: '102078', cdEcomPedido: '999', valorTotal: 37.9, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder(pickupPayload)

      const enviado = mockAntenorApiService.createOrder.mock.calls[0][0]
      expect(enviado.retiraNaLoja).toBe(true)
      expect(typeof enviado.hrCombinada).toBe('string')
      expect(new Date(enviado.hrCombinada).toString()).not.toBe('Invalid Date')
    })

    it('entrega: manda endereco completo', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2081', numeroDAV: '102079', cdEcomPedido: '999', valorTotal: 42.9, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder({
        ...pickupPayload,
        fulfillmentType: 'DELIVERY',
        deliveryAddress: { street: 'Estrada Uniao', number: '22099', neighborhood: 'Pedro do Rio', city: 'Petropolis', state: 'RJ', zipCode: '25750222' },
      })

      const enviado = mockAntenorApiService.createOrder.mock.calls[0][0]
      expect(enviado.cliente.endereco).toEqual(
        expect.objectContaining({ logradouro: 'Estrada Uniao', numero: '22099', cidade: 'Petropolis', cep: '25750222' }),
      )
    })

    it('item pesavel: quantity ja e kg e unitPrice ja e por kg -- repassa sem converter por step', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2082', numeroDAV: '102080', cdEcomPedido: '999', valorTotal: 10, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder({
        ...pickupPayload,
        items: [
          { productId: 'prod-2', erpProductId: 500, productName: 'Queijo', ean: '1234', quantity: 0.8, unitPrice: 25, subtotal: 20, isFractional: true, fractionStep: 0.4, listUnitPrice: 25 },
        ],
      })

      const enviado = mockAntenorApiService.createOrder.mock.calls[0][0]
      expect(enviado.itens[0]).toEqual(
        expect.objectContaining({ cdProduto: 500, quantidade: 0.8, precoUnitario: 25 }),
      )
    })

    it('sem erpProductId sincronizado: cai no EAN numerico como ultimo recurso', async () => {
      mockAntenorApiService.createOrder.mockResolvedValue({
        sucesso: true, cdPedido: '2083', numeroDAV: '102081', cdEcomPedido: '999', valorTotal: 10, idempotente: false,
      })
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await service.syncCreatedOrder({
        ...pickupPayload,
        items: [{ productId: 'prod-3', erpProductId: null, productName: 'X', ean: '7891234567890', quantity: 1, unitPrice: 5, subtotal: 5 }],
      })

      const enviado = mockAntenorApiService.createOrder.mock.calls[0][0]
      expect(enviado.itens[0].cdProduto).toBe(7891234567890)
    })

    it('falha na AntenorApi: registra SYNC_ORDER_FAILED (o reenvio automatico pega) e nao derruba o checkout', async () => {
      mockAntenorApiService.createOrder.mockRejectedValue(new Error('timeout'))
      mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

      await expect(service.syncCreatedOrder(pickupPayload)).resolves.toBeUndefined()

      expect(mockPrismaService.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ action: 'SYNC_ORDER_FAILED', entityId: 'order-pickup-1', changes: expect.stringContaining('timeout') }) }),
      )
    })

    // Decisao de 17/09/2026: AntenorApi principal, Solidcom fallback
    // automatico -- antes a AntenorApi so reenfileirava ela mesma via outbox.
    describe('fallback automatico pro Solidcom quando a AntenorApi falha', () => {
      beforeEach(() => {
        mockIntegrationModulesService.isEnabled.mockImplementation(async () => true) // os dois ligados
      })

      it('AntenorApi falha, Solidcom (fallback) da certo: nao enfileira outbox', async () => {
        mockAntenorApiService.createOrder.mockRejectedValue(new Error('timeout'))
        mockSolidcomERPService.syncOrder.mockResolvedValue('102099')
        mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

        await service.syncCreatedOrder(pickupPayload)

        expect(mockAntenorApiService.createOrder).toHaveBeenCalledTimes(1)
        expect(mockSolidcomERPService.syncOrder).toHaveBeenCalledTimes(1)
      })

      it('AntenorApi falha, Solidcom (fallback) TAMBEM falha: registra a falha com os dois motivos', async () => {
        mockAntenorApiService.createOrder.mockRejectedValue(new Error('timeout AntenorApi'))
        mockSolidcomERPService.syncOrder.mockRejectedValue(new Error('timeout Solidcom'))
        mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

        await expect(service.syncCreatedOrder(pickupPayload)).resolves.toBeUndefined()

        expect(mockAntenorApiService.createOrder).toHaveBeenCalledTimes(1)
        expect(mockSolidcomERPService.syncOrder).toHaveBeenCalledTimes(1)
        expect(mockPrismaService.auditLog.create).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ action: 'SYNC_ORDER_FAILED', changes: expect.stringMatching(/timeout AntenorApi.*timeout Solidcom/) }) }),
        )
      })

      it('AntenorApi da certo de primeira: Solidcom (fallback) nunca e chamado', async () => {
        mockAntenorApiService.createOrder.mockResolvedValue({
          sucesso: true, cdPedido: '2080', numeroDAV: '102078', cdEcomPedido: '999', valorTotal: 37.9, idempotente: false,
        })
        mockPrismaService.auditLog.create.mockResolvedValue({ id: 'log-1' })

        await service.syncCreatedOrder(pickupPayload)

        expect(mockSolidcomERPService.syncOrder).not.toHaveBeenCalled()
      })
    })
  })

  describe('reconcileInvoicedOrder', () => {
    const pedido = {
      id: 'order-1',
      erpDav: '102122',
      items: [{ quantity: 1, unitPrice: 18.5, product: { erpProductId: 1363, ean: '7896005801512', secondaryEans: [], name: 'Cafe' } }],
    }

    beforeEach(() => {
      mockIntegrationModulesService.isEnabled.mockImplementation(async () => true)
      mockPrismaService.order.findFirst.mockResolvedValue(pedido)
      mockPrismaService.auditLog.findFirst.mockResolvedValue(null)
      mockAntenorApiService.getOrderStatus.mockResolvedValue(null)
    })

    it('cupom ainda sem itens nao vira divergencia: espera a proxima rodada', async () => {
      mockAntenorApiService.getInvoicedItems.mockResolvedValue([])
      const r = await service.reconcileInvoicedOrder(undefined, 'order-1')
      expect(r).toEqual({ orderId: 'order-1', motivo: 'Cupom ainda sem itens registrados no PDV.' })
      expect(mockPrismaService.orderEvent.create).not.toHaveBeenCalled()
    })

    it('itens com quantidade zerada (cabecalho sem itens gravados) tambem espera', async () => {
      mockAntenorApiService.getInvoicedItems.mockResolvedValue([{ cdProduto: 1363, qtdFaturada: 0, vlUnitario: 18.5 }])
      const r = await service.reconcileInvoicedOrder(undefined, 'order-1')
      expect(r).toHaveProperty('motivo')
      expect(mockPrismaService.orderEvent.create).not.toHaveBeenCalled()
    })

    it('item cancelado no caixa e divergencia real e fica registrada (cupom fechado ha mais de 20 min)', async () => {
      mockPrismaService.orderEvent.findFirst.mockResolvedValue({ createdAt: new Date(Date.now() - 30 * 60 * 1000) })
      mockAntenorApiService.getInvoicedItems.mockResolvedValue([{ cdProduto: 1363, ean: '7896005801512', qtdFaturada: 0, vlUnitario: 18.5, canceladoNoCaixa: true }])
      await service.reconcileInvoicedOrder(undefined, 'order-1')
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'order.invoice_diverged' }) }))
    })

    it('cupom recem-fechado com so o item cortado: nao grava divergencia, confere depois (102129)', async () => {
      mockPrismaService.orderEvent.findFirst.mockResolvedValue({ createdAt: new Date() })
      mockAntenorApiService.getInvoicedItems.mockResolvedValue([{ cdProduto: 1363, ean: '7896005801512', qtdFaturada: 0, vlUnitario: 18.5, canceladoNoCaixa: true }])
      const r = await service.reconcileInvoicedOrder(undefined, 'order-1')
      expect(r).toHaveProperty('motivo')
      expect(mockPrismaService.orderEvent.create).not.toHaveBeenCalled()
    })

    it('cupom que confere grava a conferencia', async () => {
      mockAntenorApiService.getInvoicedItems.mockResolvedValue([{ cdProduto: 1363, ean: '7896005801512', qtdFaturada: 1, vlUnitario: 18.5, vlTotal: 18.5 }])
      await service.reconcileInvoicedOrder(undefined, 'order-1')
      expect(mockPrismaService.orderEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'order.invoice_reconciled' }) }))
    })
  })


  describe('pdvReceipt: ha cupom valendo antes de cancelar?', () => {
    const faturamento = { faturadoEm: 'x', numeroCupom: 216646, valorCupom: 139.8, caixaPDV: 2, meiosDePagamento: [{ descricaoModalidade: 'Cartão de Crédito' }] }
    const setup = (status: unknown, erpDav: string | null = '102276') => {
      mockPrismaService.order.findFirst.mockResolvedValueOnce({ erpDav })
      mockIntegrationModulesService.isEnabled.mockResolvedValueOnce(true)
      mockAntenorApiService.getOrderStatus.mockReset().mockImplementation(async () => { if (status instanceof Error) throw status; return status })
    }
    afterEach(() => mockIntegrationModulesService.isEnabled.mockReset().mockImplementation(async (key: string) => key !== 'antenorapi'))

    it('cupom valendo devolve numero, valor, caixa e pagamento', async () => {
      setup({ numeroDAV: '102276', statusGeral: 'FATURADO_NO_PDV', faturamento })
      expect(await service.pdvReceipt(undefined, 'o1')).toEqual({ state: 'VALID', number: 216646, value: 139.8, cashier: 2, payment: 'Cartão de Crédito' })
    })

    it('sem faturamento, ou com o cupom ja cancelado, nao ha venda valendo', async () => {
      setup({ numeroDAV: '102276', statusGeral: 'AGUARDANDO_PDV' })
      expect(await service.pdvReceipt(undefined, 'o1')).toEqual({ state: 'NONE' })
      setup({ numeroDAV: '102276', statusGeral: 'FATURADO_NO_PDV', faturamento, cancelamento: { canceladoEm: 'y' } })
      expect(await service.pdvReceipt(undefined, 'o1')).toEqual({ state: 'NONE' })
    })

    it('ERP fora diz que nao sabe, em vez de dizer que nao ha cupom', async () => {
      setup(new Error('rede'))
      expect(await service.pdvReceipt(undefined, 'o1')).toEqual({ state: 'UNKNOWN' })
    })
  })
})
