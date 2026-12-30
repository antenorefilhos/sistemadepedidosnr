import type { AdminOrder, OrderReceiptCheck } from '../services/api'
import { brl, isWeighed, itemChange, signedBrl } from './orderAdjustment'

// O que precisa de atencao no pedido (30/12/2026): junta a troca feita no caixa
// numa linha so e resume o pedido em poucas palavras.

export type ReceiptItem = OrderReceiptCheck['itens'][number]
export type ReceiptLine = { from: ReceiptItem | null; to: ReceiptItem | null; diff: number }

const round2 = (v: number) => Math.round(v * 100) / 100
const n = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** Palavras que dizem o que o produto e: sem medida, embalagem nem preposicao. */
const NOISE = new Set(['com', 'sem', 'para', 'por', 'pacote', 'unidade', 'unidades', 'garrafa', 'lata', 'caixa', 'frasco', 'sache', 'pote', 'litro', 'litros', 'tipo', 'sabor', 'tradicional', 'original'])
const words = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/\d/.test(w) && !NOISE.has(w))

/** 0 a 1: quanto o nome (a primeira palavra pesa mais) e o valor se parecem. */
function likeness(out: ReceiptItem, into: ReceiptItem): number {
  const a = words(out.nome)
  const b = words(into.nome)
  if (!a.length || !b.length) return 0
  const common = a.filter((w) => b.includes(w)).length
  if (!common) return 0
  const name = common / Math.min(a.length, b.length)
  const price = Math.min(out.valorSeparado, into.valorFaturado) / Math.max(out.valorSeparado, into.valorFaturado, 0.01)
  return name * 0.6 + price * 0.25 + (a[0] === b[0] ? 0.15 : 0)
}

const LIKELY = 0.5

/**
 * Item que saiu do cupom + item parecido que entrou = uma troca. So forma par
 * quando nome e valor batem; na duvida ficam duas linhas, como antes.
 */
export function receiptLines(items: ReceiptItem[]): ReceiptLine[] {
  const wrong = items.filter((i) => i.situacao !== 'CONFERE' && i.situacao !== 'EM_FALTA')
  const outs = wrong.filter((i) => i.situacao === 'CANCELADO_NO_CAIXA' || i.situacao === 'NAO_FATURADO')
  const ins = wrong.filter((i) => i.situacao === 'ADICIONADO_NO_CAIXA' || i.situacao === 'FALTA_COBRADA')
  const pairs = outs
    .flatMap((from) => ins.map((to) => ({ from, to, score: likeness(from, to) })))
    .filter((p) => p.score >= LIKELY)
    .sort((a, b) => b.score - a.score)
  const partner = new Map<ReceiptItem, ReceiptItem>()
  const used = new Set<ReceiptItem>()
  for (const { from, to } of pairs) {
    if (partner.has(from) || used.has(to)) continue
    partner.set(from, to)
    used.add(to)
  }
  return wrong
    .filter((i) => !used.has(i))
    .map((i) => {
      const to = partner.get(i)
      if (to) return { from: i, to, diff: round2(i.diferenca + to.diferenca) }
      return ins.includes(i) ? { from: null, to: i, diff: i.diferenca } : { from: i, to: null, diff: i.diferenca }
    })
}

export function explainLine({ from, to }: ReceiptLine): { title: string; detail: string } {
  if (from && to) return { title: `${from.nome} → ${to.nome}`, detail: 'trocado no caixa' }
  const i = (from || to)!
  const detail: Record<string, string> = {
    ADICIONADO_NO_CAIXA: `incluído no caixa (${n(i.qtdFaturada)})`,
    FALTA_COBRADA: `em falta ou trocado na separação, mas cobrado (${n(i.qtdFaturada)})`,
    CANCELADO_NO_CAIXA: 'cancelado no caixa',
    NAO_FATURADO: 'separado, mas não saiu no cupom',
    QUANTIDADE_DIVERGENTE: `separado ${n(i.qtdSeparada || 0)}, cobrado ${n(i.qtdFaturada)}`,
  }
  return { title: i.nome, detail: detail[i.situacao] || 'valor diferente' }
}

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`

/** Resumo do topo: so o que saiu do combinado. Vazio = nada a olhar. */
export function attentionSummary(order: Pick<AdminOrder, 'items' | 'receipt' | 'status'>): string[] {
  if (['CANCELLED', 'REFUNDED'].includes(order.status)) return []
  const items = order.items || []
  const kinds = items.map((i) => itemChange(i, items).kind)
  const missing = kinds.filter((k) => k === 'missing').length
  const swapped = items.filter((i) => i.status === 'SUBSTITUTED').length
  const quantity = items.filter((i, k) => kinds[k] === 'quantity' && !isWeighed(i.product)).length
  const parts = [
    missing ? count(missing, 'item em falta', 'itens em falta') : '',
    swapped ? count(swapped, 'troca na separação', 'trocas na separação') : '',
    quantity ? count(quantity, 'item com outra quantidade', 'itens com outra quantidade') : '',
  ]
  const r = order.receipt
  if (r?.temDivergencia) {
    const lines = receiptLines(r.itens)
    const money = Math.abs(r.diferenca) >= 0.01 ? `cupom ${brl(Math.abs(r.diferenca))} a ${r.diferenca > 0 ? 'mais' : 'menos'}` : 'cupom com o mesmo valor'
    parts.push(money)
    // Poucos itens: diz quais. Muitos: so quantos (a lista esta no quadro do cupom).
    if (lines.length && lines.length <= 2) parts.push(...lines.map((l) => { const e = explainLine(l); return `${lower(e.title)}: ${e.detail}` }))
    else if (lines.length) parts.push(count(lines.length, 'item diferente no caixa', 'itens diferentes no caixa'))
  }
  return parts.filter(Boolean)
}

export const lineAmount = (line: ReceiptLine) => (Math.abs(line.diff) < 0.01 ? 'mesmo valor' : signedBrl(line.diff))
