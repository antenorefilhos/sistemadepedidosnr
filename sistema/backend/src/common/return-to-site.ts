import { isAxiosError } from 'axios'

/**
 * "Voltar ao site" (02/12/2026): o produto que a API tirou do catalogo por giro lento
 * (vinho pela ADEGA_GIRO_LENTO, por exemplo) e que a loja ainda tem volta por um prazo.
 * Vencido o prazo, vale a regra normal de novo.
 */
export const RETURN_TO_SITE_DAYS = [30, 60, 90] as const

const pad = (n: number) => String(n).padStart(2, '0')

/** Dia de calendario (AAAA-MM-DD) em Brasilia, `daysAhead` dias depois de `now`. */
export function brtDatePlus(daysAhead: number, now: Date = new Date()): string {
  // Brasilia nao tem horario de verao: UTC-3 o ano todo.
  const brt = new Date(now.getTime() - 3 * 3600_000)
  brt.setUTCDate(brt.getUTCDate() + daysAhead)
  return `${brt.getUTCFullYear()}-${pad(brt.getUTCMonth() + 1)}-${pad(brt.getUTCDate())}`
}

/** A API devolve o ULTIMO dia (inclusive); a regra normal volta no dia seguinte. */
export function dayAfter(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 1))
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`
}

/**
 * A recusa da API chega como 4xx com `{ ok: false, codigo, mensagem }` (INATIVO_ERP,
 * NUNCA_POR_REGRA, EXCLUIDO_ECOMMERCE, FORA_DO_MIX_DA_LOJA, SEM_PRECO, DATA_INVALIDA...).
 * Devolve a mensagem para mostrar na tela, ou null se o erro nao for uma recusa de negocio
 * (rede, timeout, 5xx: ai quem chama devolve um erro generico).
 */
export function motivoDaRecusa(error: unknown): string | null {
  if (!isAxiosError(error)) return null
  const status = error.response?.status
  if (!status || status < 400 || status >= 500 || status === 401 || status === 403) return null
  const data = error.response?.data as { mensagem?: unknown; codigo?: unknown } | undefined
  if (typeof data?.mensagem === 'string' && data.mensagem.trim()) return data.mensagem.trim()
  return typeof data?.codigo === 'string' ? `A API recusou: ${data.codigo}.` : null
}
