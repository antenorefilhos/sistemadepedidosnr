import { describe, expect, it } from 'vitest'
import { attentionSummary, explainLine, receiptLines, type ReceiptItem } from './receiptReview'

const item = (situacao: ReceiptItem['situacao'], nome: string, valor: number): ReceiptItem => {
  const entrou = situacao === 'ADICIONADO_NO_CAIXA' || situacao === 'FALTA_COBRADA'
  return { situacao, nome, erpProductId: 1, qtdSeparada: entrou ? 0 : 1, qtdFaturada: entrou ? 1 : 0, valorSeparado: entrou ? 0 : valor, valorFaturado: entrou ? valor : 0, diferenca: entrou ? valor : -valor }
}
const titles = (items: ReceiptItem[]) => receiptLines(items).map((l) => explainLine(l).title)

describe('receiptLines', () => {
  it('cancelado + parecido cobrado = uma troca com a diferenca (102261)', () => {
    const [line, ...rest] = receiptLines([item('CANCELADO_NO_CAIXA', 'Queijo Parmesão Ralado Itambé Pacote 50g', 9.89), item('FALTA_COBRADA', 'Queijo Parmesão Ralado Galbani Pacote 50g', 8.99)])
    expect(rest).toEqual([])
    expect(line.diff).toBe(-0.9)
    expect(explainLine(line)).toEqual({ title: 'Queijo Parmesão Ralado Itambé Pacote 50g → Queijo Parmesão Ralado Galbani Pacote 50g', detail: 'trocado no caixa' })
  })
  it('duas trocas e um item avulso nao se misturam (102236)', () => {
    expect(titles([
      item('FALTA_COBRADA', 'Mini Bolo Triplo Chocolate Ana Maria Pacote 70g', 4.69),
      item('CANCELADO_NO_CAIXA', 'Bebida Láctea UHT Chocolate Tradicional Toddynho Caixinha 200ml', 3.99),
      item('CANCELADO_NO_CAIXA', 'Biscoito Cookies Original Bauducco Pacote 100g', 7.89),
      item('ADICIONADO_NO_CAIXA', 'Biscoito Cookies Chocolate Bauducco Pacote 60g', 4.99),
      item('ADICIONADO_NO_CAIXA', 'Bebida Láctea UHT Chocolate Pirakids Caixinha 200ml', 1.99),
    ])).toEqual([
      'Mini Bolo Triplo Chocolate Ana Maria Pacote 70g',
      'Bebida Láctea UHT Chocolate Tradicional Toddynho Caixinha 200ml → Bebida Láctea UHT Chocolate Pirakids Caixinha 200ml',
      'Biscoito Cookies Original Bauducco Pacote 100g → Biscoito Cookies Chocolate Bauducco Pacote 60g',
    ])
  })
  it('produtos diferentes ficam em duas linhas', () => {
    expect(titles([item('CANCELADO_NO_CAIXA', 'Ovo A Extra Branco Cart 20 Unidades', 10.99), item('ADICIONADO_NO_CAIXA', 'Panetone Gotas Chocolate A&F kg', 10.99)])).toHaveLength(2)
  })
})

describe('attentionSummary', () => {
  const picked = { id: 'a', productId: 'a', quantity: 1, unitPrice: 5, subtotal: 5, finalSubtotal: 5, status: 'PICKED' }
  const missing = { ...picked, id: 'b', status: 'MISSING', finalSubtotal: 0 }
  it('diz o que faltou e o que o caixa mudou', () => {
    const receipt = { temDivergencia: true, totalSeparado: 39.22, totalFaturado: 28.22, diferenca: -11, checkedAt: '', pagamento: null, itens: [item('CANCELADO_NO_CAIXA', 'Ovo A Extra', 10.99)] }
    expect(attentionSummary({ status: 'COMPLETED', items: [picked, missing], receipt })).toEqual(['1 item em falta', 'cupom R$ 11,00 a menos', 'ovo A Extra: cancelado no caixa'])
  })
  it('tudo certo ou cancelado: nada a dizer', () => {
    expect(attentionSummary({ status: 'COMPLETED', items: [picked], receipt: null })).toEqual([])
    expect(attentionSummary({ status: 'CANCELLED', items: [missing], receipt: null })).toEqual([])
  })
})
