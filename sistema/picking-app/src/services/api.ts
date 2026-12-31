import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || ''

const api = axios.create({ baseURL: API_URL })

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('picker_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('picker_token')
      localStorage.removeItem('picker_user')
      window.location.href = '/'
    }
    return Promise.reject(err)
  },
)

export interface OrderItem {
  id: string
  productId: string
  quantity: number
  unitPrice: number
  subtotal: number
  requestedQuantity: number | null
  fulfilledQuantity: number | null
  finalSubtotal?: number | string | null
  status: string
  /** Como o item foi confirmado (08/10/2026): CAMERA, TYPED, MANUAL ou BARCODE (antigo). */
  pickMethod?: string | null
  pickedBarcode?: string | null
  /** Nao estava no pedido do cliente: o separador incluiu. */
  addedByPicker?: boolean
  substitutedByItemId?: string | null
  /** `ALLOW` (padrao) | `DENY` -- escolha do cliente no carrinho, item a item.
   *  Ja vinha na resposta da API; faltava so declarar e mostrar. */
  substitutionPolicy?: string
  product?: {
    id: string
    name: string
    ean: string | null
    imageUrl: string | null
    unit: string | null
    isFractional: boolean | null
  }
}

/** Troca sugerida pelo separador para item em falta (08/10/2026). */
export interface SubstitutionSuggestion {
  id: string
  orderItemId: string
  productId: string
  quantity: number
  unitPrice: number
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED'
  sentAt: string | null
  decidedAt: string | null
  decidedBy: string | null
  product: { id: string; name: string; ean: string | null; unit: string | null; isFractional: boolean | null } | null
}

export interface Order {
  id: string
  customerId: string
  status: string
  /** O que o cliente aprovou no checkout; total muda conforme a separacao. */
  approvedTotal?: number | null
  total: number
  subtotal: number
  notes: string | null
  paymentMethod: string
  fulfillmentType?: string
  delivery?: number
  /** Desconto de cupom. O DAV nao leva: o caixa aplica no PDV. */
  discount?: number
  deliverySnapshot?: { freeShippingReason?: 'FIRST_ORDER' | 'EARNED' | null; freeAbove?: number | null } | null
  addressSnapshot?: {
    street?: string
    number?: string
    complement?: string
    neighborhood?: string
    city?: string
    reference?: string
    zipCode?: string
  } | null
  createdAt: string
  /** Horário marcado pelo cliente (entrega ou retirada). Null = o quanto antes. */
  scheduledFor?: string | null
  /** A partir de quando separar, já contando o horário da loja (vem da API). */
  alertFrom?: string | null
  /** DAV do Solidcom -- e o numero que se digita no PDV pra puxar o pedido. */
  erpDav?: string | null
  /** So na lista: o DAV existe, mas ainda nao pode ir ao PDV. */
  hasDav?: boolean
  /** O ajuste da separação chegou ao ERP? TOO_LATE = o cupom saiu antes. */
  erpItemsSync?: 'PENDING' | 'SENT' | 'TOO_LATE' | null
  customer?: { id: string; name: string; cpf: string; whatsapp: string }
  /** Antifraude (01/10/2026): HIGH ainda nao conferido = ligar antes de separar. */
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | null
  riskReasons?: string[] | null
  riskReviewedAt?: string | null
  items: OrderItem[]
  pickingTask?: PickingTask | null
  substitutionSuggestions?: SubstitutionSuggestion[]
}

export interface PickingTaskItem {
  id: string
  orderItemId: string
  productId: string
  requestedQuantity: number
  pickedQuantity: number | null
  finalWeight: number | null
  barcode: string | null
  notes: string | null
  status: string
}

export interface PickingTask {
  id: string
  orderId: string
  assignedToId: string | null
  assignedToName?: string | null
  /** Quem se identificou para separar (30/12/2026). */
  pickerPersonId?: string | null
  pickerName?: string | null
  status: string
  priority: number
  slaDueAt: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
  items: PickingTaskItem[]
  order?: Order
}

/** Nome cadastrado no admin para "Quem vai separar?". */
export interface PickerPerson {
  id: string
  name: string
}

export const pickerApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),

  getMe: () => api.get('/picker/me'),

  searchOrders: (params: { q?: string; status?: string; dateFrom?: string; dateTo?: string }) =>
    api.get<Order[]>('/picker/orders', { params }),

  /** So olhar: nao inicia a separacao. `task` null = ninguem comecou. */
  viewOrder: (orderId: string) =>
    api.get<{ order: Order; task: PickingTask | null; people?: PickerPerson[] }>(`/picker/orders/${orderId}`),

  startOrderPicking: (orderId: string, personId?: string) =>
    api.post<PickingTask>(`/picker/orders/${orderId}/start`, personId ? { personId } : {}),

  sendToCashier: (orderId: string, data?: { deliveryInstructions?: string }) =>
    api.post<Order>(`/picker/orders/${orderId}/send-to-cashier`, data || {}),
  /** Depois do caixa: entrega vira entregue; retirada (ou entregue) vira concluido. */
  finishOrder: (orderId: string) => api.post<Order>(`/picker/orders/${orderId}/finish`, {}),

  getTask: (id: string) =>
    api.get<PickingTask>(`/picker/tasks/${id}`),

  claimTask: (id: string) =>
    api.post<PickingTask>(`/picker/tasks/${id}/claim`),

  pickItem: (taskId: string, itemId: string, data: {
    quantity: number
    finalWeight?: number
    barcode?: string
    method?: 'CAMERA' | 'TYPED' | 'MANUAL'
    notes?: string
  }) => api.post<PickingTask>(`/picker/tasks/${taskId}/items/${itemId}/pick`, data),

  markMissing: (taskId: string, itemId: string, data: {
    reason: string
    requestSubstitution?: boolean
    notes?: string
  }) => api.post(`/picker/tasks/${taskId}/items/${itemId}/missing`, data),

  resetItem: (taskId: string, itemId: string, reason?: string) =>
    api.post<PickingTask>(`/picker/tasks/${taskId}/items/${itemId}/reset`, { reason }),

  removeItem: (taskId: string, itemId: string) =>
    api.post<PickingTask>(`/picker/tasks/${taskId}/items/${itemId}/remove`),

  addItemToOrder: (orderId: string, data: { productId: string; quantity: number; notes?: string }) =>
    api.post<PickingTask>(`/picker/orders/${orderId}/add-item`, data),

  searchProducts: (q: string) =>
    api.get<Array<{ id: string; name: string; ean: string | null; price: number; promotionalPrice: number | null; unit: string | null; isFractional?: boolean | null }>>('/picker/products/search', { params: { q } }),

  suggestSubstitution: (taskId: string, itemId: string, data: { productId: string; quantity?: number; method?: 'CAMERA' | 'TYPED' | 'MANUAL'; barcode?: string }) =>
    api.post<PickingTask>(`/picker/tasks/${taskId}/items/${itemId}/suggestion`, data),
  cancelSuggestion: (id: string) => api.post<PickingTask>(`/picker/suggestions/${id}/cancel`),
  sendSuggestions: (orderId: string) =>
    api.post<{ message: string; whatsappUrl: string; task: PickingTask }>(`/picker/orders/${orderId}/suggestions/send`),
  decideSuggestion: (id: string, accept: boolean) => api.post<PickingTask>(`/picker/suggestions/${id}/decide`, { accept }),
  expireSuggestions: (orderId: string) => api.post<PickingTask>(`/picker/orders/${orderId}/suggestions/expire`),

  finishTask: (id: string, notes?: string) =>
    api.post<PickingTask>(`/picker/tasks/${id}/finish`, { notes }),
}

export default api
