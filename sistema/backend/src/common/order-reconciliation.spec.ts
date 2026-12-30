import { itemSeparado, reconcileInvoicedItems } from './order-reconciliation'

describe('reconcileInvoicedItems', () => {
  it('item pesavel: a balanca do caixa deu mais que a separacao, e a diferenca aparece em reais', () => {
    const r = reconcileInvoicedItems(
      [{ erpProductId: 900, name: 'ALCATRA kg', quantity: 0.8, unitPrice: 49.9 }],
      [{ cdProduto: 900, descricao: 'ALCATRA kg', qtdFaturada: 0.845, vlUnitario: 49.9, vlTotal: 42.17 }],
    )

    expect(r.itens[0].situacao).toBe('QUANTIDADE_DIVERGENTE')
    expect(r.totalSeparado).toBe(39.92)
    expect(r.totalFaturado).toBe(42.17)
    expect(r.diferenca).toBe(2.25)
    expect(r.temDivergencia).toBe(true)
  })

  it('casa pelo cdProduto mesmo quando o caixa leu um EAN diferente', () => {
    // Caso real: pre-venda gravou 7622300119621, o operador leu 7622300119607
    // na lata. Mesmo produto (cdProduto 1767). Cruzar so por EAN perderia.
    const r = reconcileInvoicedItems(
      [{ erpProductId: 1767, ean: '7622300119621', name: 'FERMENTO ROYAL', quantity: 1, unitPrice: 6.69 }],
      [{ cdProduto: 1767, ean: '7622300119607', descricao: 'FERMENTO QUIMICO PO ROYAL', qtdFaturada: 1, vlUnitario: 6.69 }],
    )

    expect(r.itens).toHaveLength(1)
    expect(r.itens[0].situacao).toBe('CONFERE')
    expect(r.temDivergencia).toBe(false)
  })

  it('casa por EAN secundario quando o cdProduto nao veio', () => {
    const r = reconcileInvoicedItems(
      [{ ean: '7898910528737', secondaryEans: ['644'], name: 'BROCOLIS', quantity: 2, unitPrice: 6.99 }],
      [{ ean: '644', descricao: 'BROCOLIS AMERICANO', qtdFaturada: 2, vlUnitario: 6.99 }],
    )

    expect(r.itens[0].situacao).toBe('CONFERE')
  })

  it('item do cupom que ninguem pediu vira ADICIONADO_NO_CAIXA', () => {
    const r = reconcileInvoicedItems(
      [{ erpProductId: 137, name: 'OLEO', quantity: 1, unitPrice: 9.95 }],
      [
        { cdProduto: 137, descricao: 'OLEO SOJA SOYA', qtdFaturada: 1, vlUnitario: 9.95 },
        { cdProduto: 1484, descricao: 'ACUCAR REFINADO UNIAO', qtdFaturada: 1, vlUnitario: 4.99 },
      ],
    )

    const extra = r.itens.find((i) => i.situacao === 'ADICIONADO_NO_CAIXA')
    expect(extra?.nome).toBe('ACUCAR REFINADO UNIAO')
    expect(extra?.qtdSeparada).toBeNull()
    // O cliente esta pagando por algo que nao pediu -- tem que aparecer.
    expect(r.diferenca).toBe(4.99)
  })

  it('item cancelado no caixa nao e cobrado e nao vira "adicionado"', () => {
    const r = reconcileInvoicedItems(
      [
        { erpProductId: 137, name: 'OLEO', quantity: 1, unitPrice: 9.95 },
        { erpProductId: 200, name: 'VINHO', quantity: 1, unitPrice: 30 },
      ],
      [
        { cdProduto: 137, descricao: 'OLEO', qtdFaturada: 1, vlUnitario: 9.95 },
        { cdProduto: 200, descricao: 'VINHO', qtdFaturada: 1, vlUnitario: 30, canceladoNoCaixa: true },
      ],
    )

    const vinho = r.itens.find((i) => i.nome === 'VINHO')
    expect(vinho?.situacao).toBe('CANCELADO_NO_CAIXA')
    expect(r.temDivergencia).toBe(true)
    expect(vinho?.valorFaturado).toBe(0)
    expect(r.totalFaturado).toBe(9.95)
    // A linha cancelada nao pode reaparecer como item adicionado no caixa.
    expect(r.itens.filter((i) => i.situacao === 'ADICIONADO_NO_CAIXA')).toHaveLength(0)
  })

  it('item pedido que nao saiu no cupom conta como nao faturado', () => {
    const r = reconcileInvoicedItems(
      [
        { erpProductId: 137, name: 'OLEO', quantity: 1, unitPrice: 9.95 },
        { erpProductId: 555, name: 'PAO', quantity: 1, unitPrice: 8 },
      ],
      [{ cdProduto: 137, descricao: 'OLEO', qtdFaturada: 1, vlUnitario: 9.95 }],
    )

    expect(r.itens.find((i) => i.nome === 'PAO')?.situacao).toBe('NAO_FATURADO')
    expect(r.diferenca).toBe(-8)
  })

  it('nao casa duas linhas do pedido com a mesma linha do cupom', () => {
    // Dois itens distintos do pedido sem cdProduto e com o mesmo EAN nao podem
    // consumir a mesma linha do cupom -- senao um deles "some" do relatorio.
    const r = reconcileInvoicedItems(
      [
        { ean: '111', name: 'A', quantity: 1, unitPrice: 10 },
        { ean: '111', name: 'B', quantity: 1, unitPrice: 10 },
      ],
      [{ ean: '111', descricao: 'A', qtdFaturada: 1, vlUnitario: 10 }],
    )

    expect(r.itens).toHaveLength(2)
    expect(r.itens.map((i) => i.situacao).sort()).toEqual(['CONFERE', 'NAO_FATURADO'])
  })

  it('pedido conferido inteiro nao acusa divergencia', () => {
    const r = reconcileInvoicedItems(
      [{ erpProductId: 137, name: 'OLEO', quantity: 2, unitPrice: 9.95 }],
      [{ cdProduto: 137, descricao: 'OLEO', qtdFaturada: 2, vlUnitario: 9.95, vlTotal: 19.9 }],
    )

    expect(r.temDivergencia).toBe(false)
    expect(r.diferenca).toBe(0)
  })

  it('payload real do DAV 102071 (v1.7.1): conta a historia inteira do caixa', () => {
    // Copiado literalmente de GET /pedidos/2073/itens-faturados em 08/09/2026.
    // Serve de fixture de contrato: se o formato da AntenorApi mudar, este
    // teste quebra antes de a divergencia virar numero errado na tela.
    const faturados = [
      { nrItem: 1, cdProduto: 137, ean: '7891107101621', descricao: 'OLEO SOJA SOYA PET 900ml',
        qtdPedida: 1, qtdFaturada: 1, vlUnitario: 9.95, vlTotal: 9.95,
        canceladoNoCaixa: false, adicionadoNoCaixa: false },
      { nrItem: 2, cdProduto: 1767, ean: '7622300119607', descricao: 'FERMENTO QUIMICO PO ROYAL POTE 100g',
        qtdPedida: 1, qtdFaturada: 1, vlUnitario: 6.69, vlTotal: 6.69,
        canceladoNoCaixa: false, adicionadoNoCaixa: false },
      { nrItem: 3, cdProduto: 1484, ean: '7891910000197', descricao: 'ACUCAR REFINADO UNIAO PCT 1kg',
        qtdPedida: null, qtdFaturada: 1, vlUnitario: 4.99, vlTotal: 4.99,
        canceladoNoCaixa: false, adicionadoNoCaixa: true },
      { nrItem: 4, cdProduto: 23599, ean: null, descricao: 'FERMENTO QUIMICO PO DONA BENTA POTE',
        qtdPedida: 0, qtdFaturada: 0, vlUnitario: 6.49, vlTotal: 0,
        canceladoNoCaixa: true, adicionadoNoCaixa: false },
    ]

    // O pedido: oleo, o fermento Dona Benta (que o caixa
    // cancelou) e o Royal que entrou no lugar.
    const pedido = [
      { erpProductId: 137, ean: '7891107101621', name: 'OLEO SOJA SOYA', quantity: 1, unitPrice: 9.95 },
      { erpProductId: 23599, name: 'FERMENTO DONA BENTA', quantity: 1, unitPrice: 6.49 },
      { erpProductId: 1767, ean: '7622300119621', name: 'FERMENTO ROYAL', quantity: 1, unitPrice: 6.69 },
    ]

    const r = reconcileInvoicedItems(pedido, faturados)
    const por = (s: string) => r.itens.filter((i) => i.situacao === s)

    expect(por('CONFERE').map((i) => i.erpProductId).sort()).toEqual([137, 1767])
    // Cancelado no caixa: o cliente nao levou, entao nao paga.
    expect(por('CANCELADO_NO_CAIXA')[0].erpProductId).toBe(23599)
    expect(por('CANCELADO_NO_CAIXA')[0].valorFaturado).toBe(0)
    // Acrescentado no caixa: ele PAGA por algo que nao pediu.
    expect(por('ADICIONADO_NO_CAIXA')[0].nome).toBe('ACUCAR REFINADO UNIAO PCT 1kg')

    // Separou 23,13; pagou 21,63. A diferenca de -1,50 e a conta do
    // Dona Benta que saiu menos o acucar que entrou.
    expect(r.totalSeparado).toBe(23.13)
    expect(r.totalFaturado).toBe(21.63)
    expect(r.diferenca).toBe(-1.5)
    expect(r.temDivergencia).toBe(true)
  })

  describe('contra o que foi separado (30/12/2026)', () => {
    const produto = (erpProductId: number, name: string) => ({ erpProductId, ean: null, secondaryEans: [], name })
    const separar = (itens: Parameters<typeof itemSeparado>[0][]) => itens.map(itemSeparado)

    it('peso ajustado e item em falta fora do cupom conferem (era alarme falso)', () => {
      const r = reconcileInvoicedItems(
        separar([
          { status: 'PICKED', quantity: 0.5, fulfilledQuantity: 0.522, unitPrice: 89.9, finalSubtotal: 46.93, product: produto(1, 'QUEIJO') },
          { status: 'MISSING', quantity: 1, fulfilledQuantity: 0, unitPrice: 119.9, finalSubtotal: 0, product: produto(2, 'TENDER') },
        ]),
        [
          { cdProduto: 1, qtdFaturada: 0.522, vlTotal: 46.92 },
          { cdProduto: 2, qtdFaturada: 0, vlTotal: 0, canceladoNoCaixa: true },
        ],
      )
      expect(r.itens.map((i) => i.situacao)).toEqual(['CONFERE', 'EM_FALTA'])
      expect(r.temDivergencia).toBe(false)
      expect(r).toMatchObject({ totalSeparado: 46.93, totalFaturado: 46.92, diferenca: -0.01 })
    })

    it('item em falta cobrado no cupom acusa (102284, 102290)', () => {
      const r = reconcileInvoicedItems(
        separar([{ status: 'MISSING', quantity: 0.3, fulfilledQuantity: 0, unitPrice: 98.98, finalSubtotal: 0, product: produto(5468, 'PARMESAO') }]),
        [
          { cdProduto: 5468, qtdFaturada: 0, vlTotal: 0, canceladoNoCaixa: true },
          { cdProduto: 5468, qtdFaturada: 0.374, vlTotal: 37.02 },
        ],
      )
      expect(r.itens).toHaveLength(1)
      expect(r.itens[0]).toMatchObject({ situacao: 'FALTA_COBRADA', qtdSeparada: 0, qtdFaturada: 0.374, diferenca: 37.02 })
      expect(r.temDivergencia).toBe(true)
    })

    it('mesma quantidade com valor diferente acusa quando as linhas fecham com o cupom', () => {
      const r = reconcileInvoicedItems(
        separar([{ status: 'PICKED', quantity: 2, fulfilledQuantity: 2, unitPrice: 6.99, finalSubtotal: 13.98, product: produto(7, 'GUARANA') }]),
        [{ cdProduto: 7, qtdFaturada: 2, vlTotal: 6.99 }],
        { valorCupom: 6.99 },
      )
      expect(r.itens[0]).toMatchObject({ situacao: 'VALOR_DIVERGENTE', diferenca: -6.99 })
    })

    it('valor da linha errado na API, com o total do cupom certo, nao acusa (102119)', () => {
      const r = reconcileInvoicedItems(
        separar([{ status: 'PICKED', quantity: 2, fulfilledQuantity: 2, unitPrice: 6.99, finalSubtotal: 13.98, product: produto(7, 'GUARANA') }]),
        [{ cdProduto: 7, qtdFaturada: 2, vlTotal: 6.99 }],
        { valorCupom: 13.98 },
      )
      expect(r).toMatchObject({ temDivergencia: false, totalFaturado: 13.98, diferenca: 0 })
    })

    it('abatimento dado direto no total do caixa acusa pelo total (102278)', () => {
      const itens = separar([{ status: 'PICKED', quantity: 1, fulfilledQuantity: 1, unitPrice: 247.85, finalSubtotal: 247.85, product: produto(8, 'CESTA') }])
      const linhas = [{ cdProduto: 8, qtdFaturada: 1, vlTotal: 247.85 }]
      expect(reconcileInvoicedItems(itens, linhas, { valorCupom: 244.85 })).toMatchObject({ temDivergencia: true, diferenca: -3 })
      // O mesmo abatimento, quando ja era desconto do pedido, confere.
      expect(reconcileInvoicedItems(itens, linhas, { valorCupom: 244.85, desconto: 3 })).toMatchObject({ temDivergencia: false, diferenca: 0 })
    })

    it('mesmo produto em duas linhas dos dois lados compara o total', () => {
      const r = reconcileInvoicedItems(
        separar([
          { status: 'PICKED', quantity: 1, fulfilledQuantity: 1, unitPrice: 10, finalSubtotal: 10, product: produto(9, 'AMEIXA') },
          { status: 'PICKED', quantity: 2, fulfilledQuantity: 2, unitPrice: 10, finalSubtotal: 20, product: produto(9, 'AMEIXA') },
        ]),
        [{ cdProduto: 9, qtdFaturada: 1.5, vlTotal: 15 }, { cdProduto: 9, qtdFaturada: 1.5, vlTotal: 15 }],
      )
      expect(r.itens).toHaveLength(1)
      expect(r.itens[0]).toMatchObject({ situacao: 'CONFERE', qtdSeparada: 3, qtdFaturada: 3 })
    })
  })
})
