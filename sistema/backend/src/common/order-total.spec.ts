import { orderTotal } from './order-total'

describe('orderTotal', () => {
  it.each([
    [61.5, 6, 19, 48.5],
    [61.5, 6, 0, 67.5],
    [10, 6, 19, 6],
    [0, 0, 19, 0],
  ])('produtos %d, frete %d, desconto %d -> %d', (subtotal, delivery, discount, total) => {
    expect(orderTotal(subtotal, delivery, discount)).toBeCloseTo(total, 2)
  })
})
