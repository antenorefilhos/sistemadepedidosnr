import { orderMilestones, receiptCheck } from './order-insights'

const at = (hm: string) => new Date(`2026-12-30T${hm}:00Z`)
const ev = (type: string, hm: string, payload: unknown = {}) => ({ type: `order.${type}`, createdAt: at(hm), payload })

describe('orderMilestones', () => {
  it('usa o primeiro inicio e cupom, e o ultimo envio ao caixa', () => {
    expect(
      orderMilestones([ev('created', '11:39'), ev('picking_started', '12:38'), ev('item_picked', '12:39'), ev('sent_to_cashier', '13:00'), ev('picking_started', '13:05'), ev('sent_to_cashier', '13:13'), ev('invoiced', '13:34'), ev('completed', '15:43')]),
    ).toEqual({ pickingStartedAt: at('12:38'), sentToCashierAt: at('13:13'), invoicedAt: at('13:34'), completedAt: at('15:43') })
  })
})

describe('receiptCheck', () => {
  const items = [
    { status: 'PICKED', quantity: 0.5, fulfilledQuantity: 0.6, unitPrice: 10, finalSubtotal: 6, product: { erpProductId: 1, name: 'QUEIJO' } },
    { status: 'MISSING', quantity: 1, fulfilledQuantity: 0, unitPrice: 5, finalSubtotal: 0, product: { erpProductId: 2, name: 'PAO' } },
  ]
  // Formato gravado ate 30/12/2026, comparado com o pedido do site.
  const antigo = (extra: unknown[] = []) => ({
    totalPedido: 10,
    itens: [
      { situacao: 'QUANTIDADE_DIVERGENTE', erpProductId: 1, nome: 'QUEIJO', qtdPedida: 0.5, qtdFaturada: 0.6, valorPedido: 5, valorFaturado: 6 },
      { situacao: 'NAO_FATURADO', erpProductId: 2, nome: 'PAO', qtdPedida: 1, qtdFaturada: 0, valorPedido: 5, valorFaturado: 0 },
      ...extra,
    ],
    pagamento: { valorCupom: 6, numeroCupom: 123, meios: [] },
  })

  it('sem cupom conferido nao inventa resultado', () => {
    expect(receiptCheck(items, [ev('invoiced', '13:34')])).toBeNull()
  })

  it('evento antigo marcado como diferente confere com a separacao', () => {
    const r = receiptCheck(items, [ev('invoice_diverged', '14:00', antigo())])!
    expect(r.temDivergencia).toBe(false)
    expect(r.pagamento?.numeroCupom).toBe(123)
    expect(r.checkedAt).toEqual(at('14:00'))
  })

  it('item cancelado no caixa continua explicado na releitura do evento (102258)', () => {
    const payload = {
      itens: [
        { situacao: 'CONFERE', erpProductId: 1, nome: 'QUEIJO', qtdSeparada: 0.6, qtdFaturada: 0.6, valorSeparado: 6, valorFaturado: 6 },
        { situacao: 'CANCELADO_NO_CAIXA', erpProductId: 4, nome: 'OVO', qtdSeparada: 1, qtdFaturada: 0, valorSeparado: 10.99, valorFaturado: 0 },
      ],
      pagamento: { valorCupom: 6 },
    }
    const ovo = { status: 'PICKED', quantity: 1, fulfilledQuantity: 1, unitPrice: 10.99, finalSubtotal: 10.99, product: { erpProductId: 4, name: 'OVO' } }
    const r = receiptCheck([items[0], ovo], [ev('invoice_diverged', '14:00', payload)])!
    expect(r.itens.map((i) => i.situacao)).toEqual(['CONFERE', 'CANCELADO_NO_CAIXA'])
    expect(r.diferenca).toBe(-10.99)
  })

  it('item que so existe no cupom aparece como incluido no caixa', () => {
    const payload = { ...antigo([{ situacao: 'ADICIONADO_NO_CAIXA', erpProductId: 3, nome: 'CAFE', qtdPedida: null, qtdFaturada: 2, valorPedido: 0, valorFaturado: 59.8 }]), pagamento: { valorCupom: 65.8 } }
    const r = receiptCheck(items, [ev('invoice_diverged', '14:00', payload)])!
    expect(r.diferenca).toBe(59.8)
    expect(r.itens.at(-1)).toMatchObject({ situacao: 'ADICIONADO_NO_CAIXA', nome: 'CAFE' })
  })
})
