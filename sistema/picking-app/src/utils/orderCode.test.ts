import { describe, expect, it } from 'vitest'
import { getOrderPdvCode, hasPdvCode } from './orderCode'

const order = (status: string, erpItemsSync: 'PENDING' | 'SENT' | null = null, erpDav: string | null = '102295') =>
  ({ id: 'order_6c25cc44-e4ce39210c41', erpDav, status, erpItemsSync })

describe('DAV so aparece quando ja pode passar no caixa', () => {
  it.each(['CONFIRMED', 'PICKING', 'PICKING_PENDING', 'WAITING_CUSTOMER_SUBSTITUTION', 'PACKING'])('%s: mostra o codigo curto', (status) => {
    expect(hasPdvCode(order(status))).toBe(false)
    expect(getOrderPdvCode(order(status))).toBe('39210C41')
  })

  it('enviado, mas o ajuste nao chegou: ainda nao mostra', () => {
    expect(hasPdvCode(order('READY_FOR_CHECKOUT', 'PENDING'))).toBe(false)
  })

  it('ajuste no PDV: mostra o DAV, e segue mostrando depois do caixa', () => {
    expect(getOrderPdvCode(order('READY_FOR_CHECKOUT', 'SENT'))).toBe('102295')
    expect(getOrderPdvCode(order('READY_FOR_DELIVERY', 'SENT'))).toBe('102295')
  })

  it('sem DAV nunca finge que tem', () => {
    expect(hasPdvCode(order('READY_FOR_CHECKOUT', 'SENT', null))).toBe(false)
  })
})
