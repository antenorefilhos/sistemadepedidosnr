/**
 * Total do pedido depois da separacao. O desconto nunca passa do valor dos
 * produtos: com itens cortados, um voucher maior que o que sobrou deixaria o
 * total negativo ou comeria o frete (30/12/2026).
 */
export function orderTotal(subtotal: number, delivery: number, discount: number): number {
  return subtotal - Math.min(Math.max(0, discount), Math.max(0, subtotal)) + delivery
}
