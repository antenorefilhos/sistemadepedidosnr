/**
 * Conferencia entre o que o separador entregou ao caixa e o que o cupom cobrou.
 *
 * Ate 30/12/2026 a comparacao era com o pedido do site. Como quase todo pedido
 * tem peso ajustado ou item em falta, 104 de 155 cupons saiam como "diferentes"
 * e 79 deles batiam com a separacao: o aviso virou ruido, e a cobranca de item
 * em falta (DAV 102284) passou no meio. O que o cliente aprovou continua no
 * pedido (`approvedTotal`) e o admin mostra os tres valores.
 *
 * Logica pura de proposito: sem Prisma, sem HTTP.
 */

/** Diferenca de arredondamento do PDV em item de peso (R$ por produto). */
export const TOLERANCIA_POR_PRODUTO = 0.05
/** No total do pedido, os arredondamentos somam: ate R$ 0,02 por produto. */
const toleranciaNoTotal = (produtos: number) => Math.max(TOLERANCIA_POR_PRODUTO, 0.02 * produtos)

const CORTADO = ['MISSING', 'SUBSTITUTED', 'CANCELLED']

export type ItemSeparado = {
  /** `cdProduto` do ERP. Chave primaria de cruzamento quando existe. */
  erpProductId?: number | null
  ean?: string | null
  /** EANs alternativos do mesmo produto. 1.370 produtos tem mais de um. */
  secondaryEans?: string[] | null
  name?: string | null
  /** Zero = em falta, trocado ou cancelado: nao pode ser cobrado. */
  quantity: number
  unitPrice: number
  /** Valor da linha depois da separacao; sem ele, quantidade x preco. */
  value?: number | null
}

export type ItemFaturado = {
  cdProduto?: number | null
  ean?: string | null
  descricao?: string | null
  qtdFaturada: number
  vlUnitario?: number | null
  vlTotal?: number | null
  canceladoNoCaixa?: boolean | null
}

export type SituacaoItem =
  /** Cobrado como foi separado. */
  | 'CONFERE'
  /** Em falta na separacao e fora do cupom: certo, nao e divergencia. */
  | 'EM_FALTA'
  /** Em falta na separacao, mas o cupom cobrou. */
  | 'FALTA_COBRADA'
  /** Peso ou quantidade diferente do separado. */
  | 'QUANTIDADE_DIVERGENTE'
  /** Mesma quantidade, valor diferente. */
  | 'VALOR_DIVERGENTE'
  /** Separado, passou no caixa e o operador cancelou (o cliente desistiu do item). */
  | 'CANCELADO_NO_CAIXA'
  /** Separado e nao saiu no cupom. */
  | 'NAO_FATURADO'
  /** Saiu no cupom e nao estava no pedido. */
  | 'ADICIONADO_NO_CAIXA'

export type ItemReconciliado = {
  situacao: SituacaoItem
  nome: string
  erpProductId: number | null
  ean: string | null
  /** Null = nao estava no pedido. */
  qtdSeparada: number | null
  qtdFaturada: number
  valorSeparado: number
  valorFaturado: number
  /** Positivo = o caixa cobrou a mais. */
  diferenca: number
}

export type Reconciliacao = {
  itens: ItemReconciliado[]
  /** Itens separados menos o desconto do pedido; sem frete, como o cupom. */
  totalSeparado: number
  totalFaturado: number
  /** Positivo = cobrado acima do que foi separado. */
  diferenca: number
  temDivergencia: boolean
}

type ItemDoPedido = {
  status?: string | null
  quantity: unknown
  fulfilledQuantity?: unknown
  unitPrice: unknown
  finalUnitPrice?: unknown
  finalSubtotal?: unknown
  product?: { erpProductId?: number | null; ean?: string | null; secondaryEans?: string[] | null; name?: string | null } | null
}

/** O item do pedido como ficou depois da separacao. */
export function itemSeparado(item: ItemDoPedido): ItemSeparado {
  const cortado = CORTADO.includes(String(item.status || ''))
  return {
    erpProductId: item.product?.erpProductId ?? null,
    ean: item.product?.ean ?? null,
    secondaryEans: item.product?.secondaryEans ?? null,
    name: item.product?.name ?? null,
    quantity: cortado ? 0 : Number(item.fulfilledQuantity ?? item.quantity),
    unitPrice: Number(item.finalUnitPrice ?? item.unitPrice),
    value: cortado ? 0 : item.finalSubtotal == null ? null : Number(item.finalSubtotal),
  }
}

const doisDecimais = (n: number) => Math.round(n * 100) / 100
const gramas = (n: number) => Math.round(n * 1000)
const soma = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
const valorDaLinha = (f: ItemFaturado) => f.vlTotal ?? f.qtdFaturada * (f.vlUnitario ?? 0)

/**
 * O mesmo produto pode ser duas linhas do pedido (o separador inclui "mais um")
 * e varias do cupom (pesado em dois pacotes): compara o total do produto.
 */
function porProduto(itens: ItemSeparado[]): ItemSeparado[] {
  const grupos = new Map<string, ItemSeparado>()
  itens.forEach((item, i) => {
    const chave = item.erpProductId != null ? `p:${item.erpProductId}` : `linha:${i}`
    const valor = item.value ?? item.quantity * item.unitPrice
    const grupo = grupos.get(chave)
    if (!grupo) grupos.set(chave, { ...item, value: valor })
    else {
      grupo.quantity += item.quantity
      grupo.value = (grupo.value ?? 0) + valor
    }
  })
  return [...grupos.values()]
}

/**
 * Linhas do cupom deste produto. `cdProduto` primeiro: a pre-venda grava o EAN
 * principal e o operador le o da embalagem (fermento Royal, cdProduto 1767,
 * gravado com um EAN e faturado com outro). Por EAN, so a primeira livre.
 */
function linhasDoCupom(item: ItemSeparado, faturados: ItemFaturado[], usadas: Set<number>): number[] {
  const livres = faturados.map((_, i) => i).filter((i) => !usadas.has(i))
  if (item.erpProductId != null) {
    const mesmas = livres.filter((i) => faturados[i].cdProduto === item.erpProductId)
    if (mesmas.length) return mesmas
  }
  for (const ean of [item.ean, ...(item.secondaryEans || [])]) {
    const i = ean ? livres.find((l) => faturados[l].ean === ean) : undefined
    if (i !== undefined) return [i]
  }
  return []
}

function situacaoDe(separado: number, faturado: number, diferenca: number, confereValor: boolean, cancelado: boolean): SituacaoItem {
  if (gramas(separado) === 0) return gramas(faturado) > 0 ? 'FALTA_COBRADA' : 'EM_FALTA'
  if (gramas(faturado) === 0) return cancelado ? 'CANCELADO_NO_CAIXA' : 'NAO_FATURADO'
  if (Math.abs(diferenca) <= TOLERANCIA_POR_PRODUTO) return 'CONFERE'
  if (gramas(separado) !== gramas(faturado)) return 'QUANTIDADE_DIVERGENTE'
  return confereValor ? 'VALOR_DIVERGENTE' : 'CONFERE'
}

/**
 * `valorCupom` e o total que o caixa cobrou, e vale mais que a soma das linhas:
 * ate 01/10/2026 a AntenorApi mandava o valor do kg no lugar do total da linha
 * (DAV 102119: linhas somando R$ 12,78 num cupom de R$ 19,77). Quando as linhas
 * nao fecham com o cupom, o valor de cada uma nao serve de prova contra o item.
 */
export function reconcileInvoicedItems(
  separados: ItemSeparado[],
  faturados: ItemFaturado[],
  cupom: { valorCupom?: number | null; desconto?: number | null } = {},
): Reconciliacao {
  const somaDasLinhas = doisDecimais(soma(faturados.filter((f) => !f.canceladoNoCaixa).map(valorDaLinha)))
  const linhasFecham = cupom.valorCupom == null || Math.abs(somaDasLinhas - cupom.valorCupom) <= toleranciaNoTotal(faturados.length)
  const itens: ItemReconciliado[] = []
  const usadas = new Set<number>()

  for (const item of porProduto(separados)) {
    const linhas = linhasDoCupom(item, faturados, usadas)
    linhas.forEach((i) => usadas.add(i))
    // Linha cancelada no caixa: o cliente nao levou e nao pagou.
    const cobradas = linhas.map((i) => faturados[i]).filter((f) => !f.canceladoNoCaixa)
    const qtdFaturada = soma(cobradas.map((f) => Number(f.qtdFaturada) || 0))
    const valorFaturado = doisDecimais(soma(cobradas.map(valorDaLinha)))
    const valorSeparado = doisDecimais(item.value ?? 0)
    const diferenca = doisDecimais(valorFaturado - valorSeparado)
    itens.push({
      situacao: situacaoDe(item.quantity, qtdFaturada, diferenca, linhasFecham, linhas.length > cobradas.length),
      nome: item.name || faturados[linhas[0]]?.descricao || item.ean || 'Item',
      erpProductId: item.erpProductId ?? faturados[linhas[0]]?.cdProduto ?? null,
      ean: item.ean ?? faturados[linhas[0]]?.ean ?? null,
      qtdSeparada: gramas(item.quantity) / 1000,
      qtdFaturada: gramas(qtdFaturada) / 1000,
      valorSeparado,
      valorFaturado,
      diferenca,
    })
  }

  // Sobrou linha de cupom sem par: entrou no caixa e nao estava no pedido.
  faturados.forEach((f, i) => {
    if (usadas.has(i) || f.canceladoNoCaixa || !(Number(f.qtdFaturada) > 0)) return
    const valorFaturado = doisDecimais(valorDaLinha(f))
    itens.push({
      situacao: 'ADICIONADO_NO_CAIXA',
      nome: f.descricao || f.ean || 'Item',
      erpProductId: f.cdProduto ?? null,
      ean: f.ean ?? null,
      qtdSeparada: null,
      qtdFaturada: Number(f.qtdFaturada),
      valorSeparado: 0,
      valorFaturado,
      diferenca: valorFaturado,
    })
  })

  const produtos = soma(itens.map((i) => i.valorSeparado))
  const totalSeparado = doisDecimais(produtos - Math.min(cupom.desconto || 0, produtos))
  const totalFaturado = cupom.valorCupom ?? somaDasLinhas
  const diferenca = doisDecimais(totalFaturado - totalSeparado)
  return {
    itens,
    totalSeparado,
    totalFaturado,
    diferenca,
    temDivergencia: itens.some((i) => !['CONFERE', 'EM_FALTA'].includes(i.situacao)) || Math.abs(diferenca) > toleranciaNoTotal(itens.length),
  }
}
