/** Status em que o pedido ainda nao foi enviado ao caixa pelo app de separacao. */
export const BEFORE_CASHIER = ['PENDING', 'CONFIRMED', 'PICKING_PENDING', 'PICKING', 'WAITING_CUSTOMER_SUBSTITUTION', 'CONFERENCE_PENDING', 'PACKING']

/** Evento gravado quando o PDV fatura um pedido nesses status (102276 e 102296, 12/2026). */
export const INVOICED_EARLY = 'order.invoiced_early'
