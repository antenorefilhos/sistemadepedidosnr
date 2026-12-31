import type { Order } from '../services/api'

/**
 * Codigo que o separador digita no PDV pra puxar o pedido.
 *
 * O PDV so aceita numero -- o nosso id interno e um UUID, entao os 8 ultimos
 * caracteres dele ("#CDBCA339") nao servem pra isso. O numero certo e o DAV,
 * que o Solidcom devolve quando recebe o pedido.
 *
 * Enquanto o pedido nao sincroniza (ou se a integracao falhou) nao existe DAV;
 * nesse caso caimos no id curto, que ainda identifica o pedido no nosso lado.
 *
 * 30/12/2026: o DAV so aparece depois que o ajuste da separacao chegou ao PDV.
 * O caixa que abre antes cobra a copia do pedido original e, ao fechar, grava
 * por cima do ajuste (102292 a 102295; 13 de 117 pedidos desde novembro).
 */
type Coded = Pick<Order, 'id' | 'erpDav' | 'status' | 'erpItemsSync'>

const BEFORE_CASHIER = ['PENDING', 'CONFIRMED', 'PICKING_PENDING', 'PICKING', 'WAITING_CUSTOMER_SUBSTITUTION', 'CONFERENCE_PENDING', 'PACKING']

/** true quando o DAV ja pode ser digitado no PDV. */
export function hasPdvCode(order: Coded): boolean {
  return Boolean(order.erpDav) && !BEFORE_CASHIER.includes(order.status) && order.erpItemsSync !== 'PENDING'
}

export function getOrderPdvCode(order: Coded): string {
  return hasPdvCode(order) ? String(order.erpDav) : order.id.slice(-8).toUpperCase()
}
