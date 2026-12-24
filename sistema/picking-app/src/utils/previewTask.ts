import type { Order, PickingTask } from '../services/api'

const NOT_PICKABLE = ['CANCELLED', 'COMPLETED', 'PARTIALLY_CANCELLED', 'REFUNDED', 'DELIVERED']

/**
 * Pedido que ninguem comecou a separar ainda nao tem tarefa. Para mostrar os
 * itens sem iniciar nada, monta uma tarefa so na tela, com id vazio; a de
 * verdade nasce na primeira acao em um item.
 */
export function previewTask(order: Order): PickingTask | null {
  if (NOT_PICKABLE.includes(order.status)) return null
  const items = order.items.filter((i) => !['CANCELLED', 'SUBSTITUTED'].includes(i.status))
  if (items.length === 0) return null
  return {
    id: '',
    orderId: order.id,
    assignedToId: null,
    status: 'PENDING',
    priority: 0,
    slaDueAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: order.createdAt,
    items: items.map((i) => ({
      id: i.id,
      orderItemId: i.id,
      productId: i.productId,
      requestedQuantity: Number(i.requestedQuantity ?? i.quantity),
      pickedQuantity: null,
      finalWeight: null,
      barcode: null,
      notes: null,
      status: 'PENDING',
    })),
  }
}
