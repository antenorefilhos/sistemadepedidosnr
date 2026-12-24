import { getApiErrorMessage } from './apiError'

/**
 * Cupom recusado no fechamento nunca trava a compra (24/12/2026). Uma cliente
 * com o BEMVINDO já usado guardado no carrinho tentou 16 vezes: a etapa de
 * entrega só mostrava "você já usou esse cupom", sem jeito de tirar.
 *
 * Se a cotação com cupom leva 400, cota de novo sem ele. Passou: o problema era
 * o cupom, e `couponRefused` traz o motivo. Falhou também: o erro é outro.
 */
export async function quoteWithCouponFallback<T>(
  quote: (couponCode?: string) => Promise<T>,
  couponCode?: string | null,
): Promise<{ data: T; couponRefused: string | null }> {
  try {
    return { data: await quote(couponCode || undefined), couponRefused: null }
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status
    if (!couponCode || status !== 400) throw error
    const data = await quote(undefined)
    return { data, couponRefused: getApiErrorMessage(error, 'Esse cupom não vale para este pedido.') }
  }
}
