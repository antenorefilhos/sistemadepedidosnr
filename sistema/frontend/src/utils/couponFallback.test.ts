import { describe, expect, it, vi } from 'vitest'
import { quoteWithCouponFallback } from './couponFallback'

const erro = (status: number | undefined, message: string) =>
  Object.assign(new Error(message), status ? { response: { status, data: { message } } } : {})

describe('quoteWithCouponFallback', () => {
  it('cupom aceito: uma cotação só', async () => {
    const quote = vi.fn().mockResolvedValue('ok')
    expect(await quoteWithCouponFallback(quote, 'BEMVINDO')).toEqual({ data: 'ok', couponRefused: null })
    expect(quote.mock.calls).toEqual([['BEMVINDO']])
  })

  it('cupom já usado: cota sem ele e devolve o motivo', async () => {
    const quote = vi.fn().mockRejectedValueOnce(erro(400, 'Você já aproveitou esse cupom.')).mockResolvedValueOnce('sem cupom')
    expect(await quoteWithCouponFallback(quote, 'BEMVINDO')).toEqual({ data: 'sem cupom', couponRefused: 'Você já aproveitou esse cupom.' })
    expect(quote.mock.calls).toEqual([['BEMVINDO'], [undefined]])
  })

  it('erro que não é do cupom continua aparecendo', async () => {
    const quote = vi.fn().mockRejectedValue(erro(400, 'Produto indisponível.'))
    await expect(quoteWithCouponFallback(quote, 'BEMVINDO')).rejects.toThrow('Produto indisponível.')
  })

  it('sem cupom, ou queda de rede: não tenta de novo', async () => {
    const semCupom = vi.fn().mockRejectedValue(erro(400, 'x'))
    await expect(quoteWithCouponFallback(semCupom, null)).rejects.toThrow('x')
    expect(semCupom).toHaveBeenCalledTimes(1)
    const semRede = vi.fn().mockRejectedValue(erro(undefined, 'rede'))
    await expect(quoteWithCouponFallback(semRede, 'BEMVINDO')).rejects.toThrow('rede')
    expect(semRede).toHaveBeenCalledTimes(1)
  })
})
