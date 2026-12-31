import type { OrderTimes } from '../utils/orderTimes'
import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001'

export const resolveApiUrl = (value?: string | null) => {
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('/branding/')) return value
  return `${API_URL}${value.startsWith('/') ? value : `/${value}`}`
}

export interface AdminProduct {
  id: string
  ean: string
  name: string
  erpProductId?: number | null
  secondaryEans?: string[]
  erpDescription?: string | null
  pdvDescription?: string | null
  category?: string | null
  ecommerceCategory?: string | null
  promotionalPriceValidUntil?: string | null
  erpMissingSince?: string | null
  alternativeDescription?: string | null
  classification01?: string | null
  classification02?: string | null
  classification03?: string | null
  classification04?: string | null
  price: number
  promotionalPrice?: number | null
  stock?: number | null
  unit?: string
  badges?: string | null
  titleMask?: string | null
  titleMaskShort?: string | null
  videoUrl?: string | null
  syncOption?: 'ESTOQUE' | 'SEMPRE' | 'NUNCA' | null
  origin?: string | null
  active: boolean
  isFractional?: boolean | null
  fractionStep?: number | null
  manualIsFractional?: boolean | null
  manualFractionStep?: number | null
}

export interface AdminProductsResponse {
  data: AdminProduct[]
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface CmsCategory {
  id: string
  name: string
  parentId: string | null
  priority: number
  active: boolean
  children?: CmsCategory[]
}

export interface DepartmentOverview {
  id: string
  name: string
  shortName: string | null
  active: boolean
  priority: number
  requiresAgeVerification: boolean
  onSite: number
  offSite: number
  noPhoto: number
  promo: number
  orders: number
  revenue: number
}

export interface ProductPayload {
  ean: string
  name: string
  alternativeDescription?: string | null
  classification01?: string | null
  classification02?: string | null
  classification03?: string | null
  classification04?: string | null
  price: number
  promotionalPrice?: number | null
  stock?: number | null
  unit?: string | null
  badges?: string | null
  titleMask?: string | null
  titleMaskShort?: string | null
  videoUrl?: string | null
  syncOption?: 'ESTOQUE' | 'SEMPRE' | 'NUNCA' | null
  origin?: string | null
  manualIsFractional?: boolean | null
  manualFractionStep?: number | null
}

export interface MercadologicalTreeLeaf {
  value: string
}

export interface MercadologicalTreeLevel3 {
  value: string
  children: MercadologicalTreeLeaf[]
}

export interface MercadologicalTreeLevel2 {
  value: string
  children: MercadologicalTreeLevel3[]
}

export interface MercadologicalTreeLevel1 {
  value: string
  children: MercadologicalTreeLevel2[]
}

export interface MercadologicalTreeResponse {
  data: MercadologicalTreeLevel1[]
}

export interface SolidcomSyncHistoryItem {
  id: string
  at: string
  products: number
  synced: number
  errors: number
}

export interface SolidcomStatusResponse {
  integration: 'solidcom'
  enabled?: boolean
  removable?: boolean
  note?: string
  productsCount: number
  lastSync: SolidcomSyncHistoryItem | null
  history: SolidcomSyncHistoryItem[]
}

export interface IntegrationModuleDescriptor {
  key: 'solidcom' | 'antenorapi' | 'hubspot' | 'nfe' | 'payments'
  name: string
  enabled: boolean
  removable: boolean
  notes?: string
}

export interface SolidcomOrderSyncFailureItem {
  id: string
  orderId: string
  action: 'SYNC_ORDER_FAILED' | 'SYNC_ORDER_RETRY_FAILED'
  createdAt: string
  details: Record<string, unknown>
}

export interface SolidcomOrderSyncFailuresResponse {
  total: number
  items: SolidcomOrderSyncFailureItem[]
}

export interface SolidcomOrderSyncFailureDetailResponse {
  found: boolean
  orderId: string
  action?: 'SYNC_ORDER_FAILED' | 'SYNC_ORDER_RETRY_FAILED'
  createdAt?: string
  details?: Record<string, unknown>
}

export interface InternalOrderCustomerContractResponse {
  id: string
  cpf?: string | null
  name: string | null
  whatsapp: string
  email: string | null
}

export interface InternalOrderItemContractResponse {
  productId: string
  productName: string | null
  ean: string | null
  quantity: number
  unitPrice: number
  subtotal: number
  scannedCode?: string | null
}

export interface InternalOrderContractResponse {
  orderId: string
  customerId: string
  fulfillmentType?: string
  fulfillmentSlotId?: string | null
  deliveryAreaId?: string | null
  status: string
  paymentStatus?: string
  paymentMethod: string
  subtotal: number
  delivery: number
  discount: number
  total: number
  notes: string | null
  customer: InternalOrderCustomerContractResponse
  items: InternalOrderItemContractResponse[]
}

export interface SolidcomOrderContractPreviewResponse {
  found: boolean
  orderId: string
  source?: 'snapshot' | 'live'
  contract?: InternalOrderContractResponse
  externalPreview?: Record<string, unknown>
}

export interface SolidcomOrderContractHistoryItem {
  id: string
  action: 'INTERNAL_ORDER_CONTRACT_SNAPSHOT' | 'INTERNAL_ORDER_CANCELLATION_SNAPSHOT'
  createdAt: string
  contract: InternalOrderContractResponse | null
  externalPreview: Record<string, unknown> | null
  externalOrderNumber: number | null
  reason: string | null
}

export interface SolidcomOrderContractHistoryResponse {
  orderId: string
  total: number
  items: SolidcomOrderContractHistoryItem[]
}

export interface SolidcomRemoteOrderResponse {
  found: boolean
  orderId: string
  externalOrderNumber: number
  remoteOrder: Record<string, unknown>
}

export interface SolidcomReconcileItem {
  orderId: string
  externalOrderNumber: number | null
  status: 'matched' | 'local_only' | 'remote_only'
  localSnapshot: Record<string, unknown> | null
  remoteOrder: Record<string, unknown> | null
}

export interface SolidcomReconcileResponse {
  period: { from: string; to: string }
  summary: { total: number; matched: number; localOnly: number; remoteOnly: number }
  items: SolidcomReconcileItem[]
}

export interface CrmHealthResponse {
  integration: 'crm'
  provider: 'HubSpot'
  status: 'ready' | 'partial' | 'not_configured'
  configured: boolean
  portalId: string | null
  checks: {
    apiKey: boolean
    portalId: boolean
    defaultOwner: boolean
  }
  notes: string
}

export interface FiscalHealthResponse {
  integration: 'fiscal'
  provider: string
  status: 'ready' | 'partial' | 'not_configured'
  configured: boolean
  checks: {
    providerName: boolean
    providerUrl: boolean
    apiKey: boolean
    cnpjEmitente: boolean
    certPath: boolean
  }
  notes: string
}

export interface CrmContactContract {
  customerId: string
  email: string | null
  firstName: string
  lastName: string
  phone: string
  cpf: string
  lifecycleStage: 'customer'
  eventType: 'customer_registered'
  registeredAt: string
  properties: {
    email: string | null
    firstname: string
    lastname: string
    phone: string
    cpf_documento: string
    lifecyclestage: string
  }
}

export interface CrmContactPreviewResponse {
  found: boolean
  customerId: string
  source?: 'live'
  contract?: CrmContactContract
}

export interface FiscalDocumentItemContract {
  productId: string
  ean: string
  descricao: string
  quantidade: number
  valorUnitario: number
  valorTotal: number
  ncm: string
  cfop: string
  cst: string
  unidade: string
}

export interface FiscalDocumentContract {
  orderId: string
  naturezaOperacao: string
  dataEmissao: string
  emitenteCnpj: string
  destinatarioNome: string
  destinatarioCpf: string
  valorSubtotal: number
  valorDesconto: number
  valorFrete: number
  valorTotal: number
  observacoes: string | null
  itens: FiscalDocumentItemContract[]
}

export interface FiscalDocumentPreviewResponse {
  found: boolean
  orderId: string
  source?: 'live'
  contract?: FiscalDocumentContract
}

export interface ChargeContract {
  orderId: string
  customerId: string
  customerName: string
  customerPhone: string
  amount: number
  method: string
  description: string
  pixKey: string | null
  expiresInSeconds: number
  metadata: { orderId: string; customerId: string; paymentMethod: string }
}

export interface ChargePreviewResponse {
  found: boolean
  orderId: string
  source?: 'live'
  contract?: ChargeContract
}

export interface IntegrationSnapshotHistoryItem {
  id: string
  action: string
  createdAt: string
  contract: Record<string, unknown> | null
}

export interface CrmContactHistoryResponse {
  customerId: string
  total: number
  items: IntegrationSnapshotHistoryItem[]
}

export interface CrmSyncResult {
  success: boolean
  hubspotId?: string
  action?: 'created' | 'updated'
  error?: string
  contract?: CrmContactContract
}

export interface FiscalEmitResult {
  success: boolean
  ref?: string
  chaveNfe?: string
  numeroNfe?: string
  error?: string
  contract?: FiscalDocumentContract
}

export interface ChargeResult {
  success: boolean
  chargeId?: string
  paymentTransactionId?: string
  paymentUrl?: string
  pixCopiaECola?: string
  error?: string
  contract?: ChargeContract
}

export interface PaymentEventLedgerItem {
  id: string
  transactionId: string
  type: string
  signatureOk: boolean
  providerEventId?: string | null
  receivedAt: string
}

export interface RefundLedgerItem {
  id: string
  orderId: string
  transactionId?: string | null
  status: string
  amount: number | string
  reason: string
  providerRef?: string | null
  createdAt: string
}

export interface PaymentTransactionLedgerItem {
  id: string
  orderId: string
  provider: string
  method: string
  status: string
  amount: number | string
  currency: string
  providerRef?: string | null
  idempotencyKey?: string | null
  metadata?: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  events?: PaymentEventLedgerItem[]
  refunds?: RefundLedgerItem[]
}

export interface PaymentReconciliationResponse {
  run: Record<string, unknown>
  summary: {
    matched: number
    missingProvider: number
    missingLocal: number
    amountMismatch: number
    totalDifference: number
  }
  report: {
    matched: Array<Record<string, unknown>>
    missingProvider: Array<Record<string, unknown>>
    missingLocal: Array<Record<string, unknown>>
    amountMismatch: Array<Record<string, unknown>>
    generatedAt: string
  }
}

export interface FiscalDocumentHistoryResponse {
  orderId: string
  total: number
  items: IntegrationSnapshotHistoryItem[]
}

export interface ChargeHistoryResponse {
  orderId: string
  total: number
  items: IntegrationSnapshotHistoryItem[]
}

export interface SalesAnalyticsPoint {
  date: string
  total: number
  orders: number
}

export interface SalesAnalyticsResponse {
  period: string
  data: SalesAnalyticsPoint[]
}

export interface StatusAnalyticsResponse {
  total: number
  data: Array<{ status: string; count: number }>
}

export interface RevenueAnalyticsResponse {
  today: number
  week: number
  month: number
  delta: {
    todayVsYesterday: number
    weekVsPreviousWeek: number
    monthVsPreviousMonth: number
  }
}

export interface TopProductAnalyticsItem {
  productId: string
  name: string
  ean: string
  quantity: number
  revenue: number
  orders: number
}

// Phase 17 — Analytics Pro
export interface CustomerOriginItem {
  origin: string
  count: number
}

export interface CategoryRevenueItem {
  category: string
  revenue: number
  orders: number
}

export interface RevenueHeatmapPoint {
  dayOfWeek: number
  hourOfDay: number
  total: number
}

export interface ConversionFunnelResponse {
  views: number
  addedToCart: number
  checkoutStarted: number
  purchased: number
}

export interface SearchInsightTerm {
  query: string
  count: number
  noResults: number
  noResultRate: number
  suggestionUsage: number
  correctedCount: number
  suggestionRate: number
  correctedRate: number
  addToCartCount: number
  conversionRate: number
  adDemandScore: number
  lastAt: string
}

export interface SearchCorrectionInsight {
  originalQuery: string
  correctedQuery: string
  count: number
  lastAt: string
}

export interface SearchInsightsResponse {
  totals: {
    searches: number
    uniqueTerms: number
    noResultSearches: number
    noResultRate: number
    suggestionUsage: number
    correctedSearches: number
    correctionRate: number
    avgResults: number
    searchesWithKnownResultCount: number
    searchAddToCart: number
    searchConversionRate: number
  }
  topTerms: SearchInsightTerm[]
  noResultTerms: SearchInsightTerm[]
  topConvertingTerms: Array<{
    query: string
    searches: number
    addToCartCount: number
    conversionRate: number
  }>
  adOpportunities: Array<{
    query: string
    searches: number
    noResultRate: number
    suggestionRate: number
    correctedRate: number
    adDemandScore: number
    adTier: 'ouro' | 'prata' | 'bronze'
  }>
  topCorrections: SearchCorrectionInsight[]
  topCorrectedIntentTargets: Array<{
    query: string
    count: number
  }>
}

export interface AdminOrderItem {
  id: string
  productId: string
  product?: { name: string; ean: string; isFractional?: boolean | null; unit?: string | null }
  /** Como o separador confirmou (08/10/2026): CAMERA, TYPED, MANUAL ou BARCODE (antigo). */
  pickMethod?: string | null
  pickedBarcode?: string | null
  /** Nao estava no pedido: o separador incluiu. */
  addedByPicker?: boolean
  quantity: number
  unitPrice: number
  subtotal: number
  requestedQuantity?: number | string | null
  fulfilledQuantity?: number | string | null
  finalUnitPrice?: number | string | null
  finalSubtotal?: number | string | null
  status?: string
  substitutionPolicy?: string
  substitutedByItemId?: string | null
  cutReason?: string | null
  pickerNotes?: string | null
}

export interface AdminOrderSummary {
  id: string
  status: string
  createdAt: string
  updatedAt: string
  scheduledFor?: string | null
  erpDav?: string | null
  total: number
  paymentMethod?: string | null
  paymentStatus?: string | null
  notes?: string | null
  fulfillmentType?: string | null
  addressSnapshot?: { neighborhood?: string; street?: string; number?: string } | null
  customer?: { id: string; name: string; whatsapp?: string | null } | null
  _count?: { items: number }
  delivery?: number
  times?: OrderTimes
  /** Valor do cupom do caixa, sem frete. */
  receiptTotal?: number | null
  /** O caixa ja faturou e o pedido continua em separacao aqui. */
  earlyReceipt?: { at: string; number: number | null; value: number | null } | null
  /** Alguem ja conferiu esta diferenca (volta a false se os valores mudarem). */
  receiptReviewed?: boolean
  /** Quem se identificou no app de separacao. */
  pickerName?: string | null
}

/** Cupom do caixa contra o que foi separado (o servidor refaz a conta a cada leitura). */
export interface OrderReceiptCheck {
  temDivergencia: boolean
  totalSeparado: number
  totalFaturado: number
  diferenca: number
  checkedAt: string
  itens: Array<{
    situacao: 'CONFERE' | 'EM_FALTA' | 'FALTA_COBRADA' | 'QUANTIDADE_DIVERGENTE' | 'VALOR_DIVERGENTE' | 'CANCELADO_NO_CAIXA' | 'NAO_FATURADO' | 'ADICIONADO_NO_CAIXA'
    nome: string
    erpProductId: number | null
    qtdSeparada: number | null
    qtdFaturada: number
    valorSeparado: number
    valorFaturado: number
    diferenca: number
  }>
  pagamento: { valorCupom?: number | null; numeroCupom?: number | null; caixaPDV?: number | null; meios?: Array<{ descricao: string; valor: number; troco: number }> } | null
}

export interface AdminOrderEvent {
  id: string
  orderId: string
  type: string
  payload: Record<string, unknown>
  actorType: string
  actorId?: string | null
  actorName?: string | null
  createdAt: string
}

export interface AdminOrder {
  id: string
  customerId: string
  erpDav?: string | null
  scheduledFor?: string | null
  updatedAt?: string
  deliveryInstructions?: string | null
  customer?: { id: string; name: string; whatsapp: string; email?: string }
  items: AdminOrderItem[]
  subtotal: number
  discount: number
  delivery: number
  total: number
  /** O que o cliente aprovou no checkout; total muda na separacao. */
  approvedTotal?: number | null
  approvedSubtotal?: number | null
  status: string
  paymentStatus?: string
  paymentMethod?: string
  notes?: string | null
  cancellationReason?: string | null
  /** Antifraude (01/10/2026). */
  riskScore?: number | null
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | null
  riskReasons?: string[] | null
  riskReviewedAt?: string | null
  channel?: string
  fulfillmentType?: string
  addressSnapshot?: {
    street?: string
    number?: string
    complement?: string
    neighborhood?: string
    city?: string
    state?: string
    zipCode?: string
    reference?: string
  } | null
  deliverySnapshot?: { freeShippingReason?: 'FIRST_ORDER' | 'EARNED' | null; freeAbove?: number | null } | null
  createdAt: string
  events?: AdminOrderEvent[]
  times?: OrderTimes
  receipt?: OrderReceiptCheck | null
  /** O caixa ja faturou e o pedido continua em separacao aqui. */
  earlyReceipt?: { at: string; number: number | null; value: number | null } | null
  receiptReview?: { at: string; by?: string | null } | null
  pickerName?: string | null
  pickingTaskId?: string | null
  /** Quantos pedidos validos o cliente tinha ate este, contando ele. */
  customerOrderNumber?: number
  /** Ajuste da separacao no caixa: PENDING | SENT | TOO_LATE. */
  erpItemsSync?: string | null
}

export interface PickingTaskItem {
  id: string
  taskId: string
  orderItemId: string
  productId: string
  requestedQuantity: number | string
  pickedQuantity?: number | string | null
  finalWeight?: number | string | null
  status: string
  barcode?: string | null
  notes?: string | null
}

export interface PackingChecklist {
  id: string
  orderId: string
  taskId?: string | null
  status: string
  items: Array<Record<string, unknown>>
  checkedById?: string | null
  notes?: string | null
  createdAt: string
}

export interface PickingTask {
  id: string
  tenantId: string
  storeId: string
  orderId: string
  status: string
  priority: number
  slaDueAt?: string | null
  assignedToId?: string | null
  startedAt?: string | null
  completedAt?: string | null
  createdAt: string
  updatedAt: string
  items: PickingTaskItem[]
  order?: AdminOrder | null
  checklist?: PackingChecklist | null
}

export interface PickingPerformanceResponse {
  period: { from: string; to: string }
  totals: { tasks: number; completed: number; delayed: number }
  delayedByStage: Record<string, number>
  pickers: Array<{
    pickerId: string
    tasksCompleted: number
    itemsPicked: number
    itemsMissing: number
    substitutions: number
    pickingSeconds: number
    avgStartDelaySeconds: number
    itemsPerMinute: number
  }>
  snapshots: Array<Record<string, unknown>>
}

export interface AdminCustomer {
  id: string
  name: string
  cpf: string
  whatsapp: string
  email?: string
  createdAt: string
  blocked?: boolean
  blockedReason?: string | null
  /** true quando o cliente aceitou notificacao push em pelo menos um aparelho. */
  pushEnabled?: boolean
  /** Uma assinatura por aparelho/navegador: mesmo cliente no celular e no PC conta 2. */
  pushSubscriptionCount?: number
  addresses?: Array<{
    id: string
    street: string
    number: string
    complement?: string
    neighborhood: string
    city: string
    state: string
    zipCode: string
    /** Localidade da tabela de frete (quando o CEP cobre mais de uma). */
    locality?: string | null
    deliveryPointCode?: string | null
    isDefault: boolean
  }>
}

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

type RetryableConfig = {
  _retryCount?: number
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function getApiErrorMessage(error: unknown, fallback = 'Ocorreu um erro inesperado'): string {
  const err = error as Record<string, unknown> | null | undefined
  
  if (typeof err?.userMessage === 'string' && err.userMessage.trim()) {
    return err.userMessage
  }

  const data = (err?.response as Record<string, unknown>)?.data
  const msg = (data as Record<string, unknown>)?.message

  if (Array.isArray(msg)) {
    return msg.join('\n')
  }

  if (typeof msg === 'string' && msg.trim()) {
    return msg
  }

  if (typeof err?.message === 'string' && err.message.trim()) {
    return err.message
  }

  return fallback
}

// Add token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('adminToken')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = (error.config || {}) as RetryableConfig
    const status = error.response?.status
    const requestUrl = String(error.config?.url || '')
    const isAuthEndpoint = requestUrl.includes('/auth/login')
    const hasResponse = !!error.response
    const shouldRetryNetworkOrServer = !hasResponse || (status >= 500 && status < 600)

    if (shouldRetryNetworkOrServer) {
      const retryCount = config._retryCount || 0
      if (retryCount < 2) {
        config._retryCount = retryCount + 1
        const delayMs = 300 * Math.pow(2, retryCount)
        await sleep(delayMs)
        return api.request({ ...(error.config || {}), ...config })
      }
    }

    if (status === 401 && !isAuthEndpoint) {
      localStorage.removeItem('adminToken')
      localStorage.removeItem('adminData')

      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
      error.userMessage = 'Sessao expirada. Faca login novamente.'
    }

    if (status === 403) {
      if (window.location.pathname !== '/forbidden') {
        window.location.href = '/forbidden'
      }
      error.userMessage = 'Acesso negado para este recurso.'
    }

    if (status === 404) {
      error.userMessage = 'Recurso nao encontrado.'
    }

    if (status === 429) {
      error.userMessage = 'Muitas tentativas de login. Aguarde 1 minuto e tente novamente.'
    }

    if (status === 500) {
      error.userMessage = 'Erro interno do servidor. Tente novamente.'
    }

    if (!hasResponse) {
      error.userMessage = 'Sem conexao com o servidor. Verifique sua internet e tente novamente.'
    }

    return Promise.reject(error)
  },
)

export const authAPI = {
  login: (email: string, password: string) => api.post('/auth/login', { email, password }),
  forgotPassword: (email: string) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token: string, newPassword: string) => api.post('/auth/reset-password', { token, newPassword }),
}

/** Catalogo do admin (29/09/2026): situacao no site com motivo. */
export type CatalogTab = 'site' | 'noPhoto' | 'promo' | 'offSite' | 'adjusted' | 'inactive' | 'all'
export interface CatalogProduct {
  id: string
  ean: string
  erpProductId: number | null
  secondaryEans: string[]
  name: string
  displayName: string
  titleMask: string | null
  erpDescription: string | null
  pdvDescription: string | null
  alternativeDescription: string | null
  price: number
  promotionalPrice: number | null
  promotionalPriceValidUntil: string | null
  stock: number | null
  unit: string
  isFractional: boolean
  fractionStep: number | null
  manualIsFractional: boolean | null
  manualFractionStep: number | null
  badges: string | null
  videoUrl: string | null
  ecommerceCategory: string | null
  classification01: string | null
  classification02: string | null
  classification03: string | null
  classification04: string | null
  active: boolean
  erpActive: boolean
  syncOption: string
  erpSyncOption: string | null
  siteVisibility: 'OCULTO' | 'SEMPRE' | null
  /** Só preenchido com siteVisibility === 'OCULTO': prazo do "Ocultar até". */
  siteVisibilityUntil: string | null
  categoryOverrideId: string | null
  /** Dias da semana em que vende (0 = domingo); vazio = todos. */
  saleWeekdays: number[]
  /** Saiu do catalogo que a API manda (sem mix e sem venda recente no caixa). */
  erpMissingSince: string | null
  /** Ficha do vinho (so do site): tipo, pais, uvas, descricao... */
  wineProfile?: Record<string, unknown> | null
  categoryId: string | null
  categoryName: string | null
  hasPhoto: boolean
  /** Muda quando a foto e trocada: vai na URL da miniatura para nao pegar cache. */
  photoVersion?: number | null
  onPromo: boolean
  status: 'ON' | 'OFF' | 'HIDDEN' | 'INACTIVE'
  reason: string | null
  /** "Voltar para o site": a API fixou o produto até `until` (inclusive, AAAA-MM-DD). */
  returnedToSite: { until: string; backToNormalOn: string; by: string | null } | null
  /** A API tirou o produto por giro lento e dá para trazê-lo de volta. */
  canReturnToSite: boolean
  updatedAt: string
}
export interface CatalogResponse {
  data: CatalogProduct[]
  total: number
  page: number
  limit: number
  tab: CatalogTab
  counts: Record<CatalogTab, number>
  categories: Array<{ id: string; name: string }>
  sync: {
    lastFull: { at: string; products?: number; synced?: number; errors?: number; deactivated?: number } | null
    lastRecent: { at: string; received: number } | null
    job: { running: boolean; startedAt: string | null; finishedAt: string | null; lastError: string | null }
  }
}

/** Giro de produto (16/10/2026): o que já vendeu, quanto e há quanto tempo não vende. */
export interface ProductTurnoverRow {
  productId: string
  name: string
  ean: string | null
  erpProductId: number | null
  category: string | null
  unitsSold: number
  ordersCount: number
  revenue: number
  lastSoldAt: string
  onSite: boolean
}
export interface ProductTurnoverReport {
  data: ProductTurnoverRow[]
  soldProductsCount: number
  sellableCatalogCount: number
}

export const productsAPI = {
  getAll: () => api.get('/products'),
  getAdmin: (params: {
    page?: number
    limit?: number
    search?: string
    classification01?: string
    classification02?: string
    classification03?: string
    classification04?: string
    outOfStock?: boolean
    inactive?: boolean
    uncategorized?: boolean
  }) =>
    api.get<AdminProductsResponse>('/products/admin', { params }),
  getMercadologicalTree: () => api.get<MercadologicalTreeResponse>('/products/admin/mercadological-tree'),
  catalog: (params: { tab?: CatalogTab; search?: string; category?: string; page?: number; limit?: number }) =>
    api.get<CatalogResponse>('/products/admin/catalog', { params }),
  /** Um produto so, no mesmo formato do catalogo, esteja ou nao no site. */
  catalogById: (id: string) => api.get<CatalogResponse>('/products/admin/catalog', { params: { id } }),
  turnoverReport: () => api.get<ProductTurnoverReport>('/products/admin/turnover-report'),
  updateSite: (
    id: string,
    data: {
      visibility?: 'ERP' | 'OCULTO' | 'SEMPRE'
      /** Só vale junto de visibility: 'OCULTO'. ISO date; omitir/null = sem prazo. */
      visibilityUntil?: string | null
      categoryId?: string | null
      displayName?: string | null
      saleWeekdays?: number[]
      wineProfile?: Record<string, unknown> | null
    },
  ) => api.patch(`/products/admin/${id}/site`, data),
  returnToSite: (id: string, days: 30 | 60 | 90) =>
    api.post<{ ok: true; until: string; backToNormalOn: string; stockInErp: number | null; onSiteNow: boolean | null }>(`/products/admin/${id}/return-to-site`, { days }),
  undoReturnToSite: (id: string) => api.delete(`/products/admin/${id}/return-to-site`),
  createAdmin: (data: ProductPayload) => api.post('/products/admin', data),
  create: (data: ProductPayload) => api.post('/products', data),
  update: (id: string, data: Partial<ProductPayload>) => api.put(`/products/${id}`, data),
  delete: (id: string) => api.delete(`/products/${id}`),
  sync: () => api.get('/products/sync'),
  syncBackground: () => api.post<{ started: boolean; alreadyRunning: boolean }>('/products/admin/sync'),
  syncStatus: () =>
    api.get<{
      running: boolean
      startedAt: string | null
      finishedAt: string | null
      lastResult: any
      lastError: string | null
    }>('/products/admin/sync/status'),
  reindexSearch: () => api.post('/products/admin/reindex-search'),
  getTopAnalytics: (limit = 5) => api.get<TopProductAnalyticsItem[]>('/products/analytics/top', { params: { limit } }),
  uploadImage: (ean: string, file: File, slot: '1' | '2' = '1') => {
    const formData = new FormData()
    formData.append('file', file)
    const url = slot === '2' ? `/uploads/product/${ean}/2` : `/uploads/product/${ean}`
    return api.post<{ success: boolean; url: string }>(url, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
  },
  deleteImage: (ean: string, slot: '1' | '2' = '1') => {
    const url = slot === '2' ? `/uploads/product/${ean}/2` : `/uploads/product/${ean}`
    return api.delete<{ success: boolean; deleted: boolean }>(url)
  },
}

export type PdvReceipt = { state: 'VALID' | 'NONE' | 'UNKNOWN'; number?: number | null; value?: number | null; cashier?: number | null; payment?: string | null }

export const ordersAPI = {
  getAll: (params?: { status?: string; search?: string }) => api.get<AdminOrder[]>('/admin/orders', { params }),
  getOne: (id: string) => api.get<AdminOrder>(`/admin/orders/${id}`),
  updateStatus: (id: string, status: string, reason?: string) =>
    status === 'CANCELLED'
      ? api.post<AdminOrder>(`/admin/orders/${id}/cancel`, { ...(reason && { reason }) })
      // Passa pela regra do servidor (status valido, cancelado nao reabre,
      // aviso ao cliente) e registra quem mudou. Antes gravava direto como evento.
      : api.post<AdminOrder>(`/admin/orders/${id}/status`, { status, ...(reason && { reason }) }),
  /** Cupom valendo no caixa agora; consultado antes de cancelar. */
  linkReceipt: (id: string) => api.post<AdminOrder>(`/admin/orders/${id}/link-receipt`),
  pdvReceipt: (id: string) => api.get<PdvReceipt>(`/admin/orders/${id}/pdv-receipt`),
  /** Lista enxuta para a tela de pedidos (so o que as linhas mostram). */
  listSummary: (params?: { productId?: string }) => api.get<AdminOrderSummary[]>('/admin/orders', { params: { view: 'summary', limit: 1000, ...params } }),
  update: (id: string, data: { paymentStatus?: string; paymentMethod?: string }) => api.put(`/orders/${id}`, data),
  cancelItem: (orderId: string, itemId: string, data?: { reason?: string; pickerNotes?: string }) =>
    api.post(`/admin/orders/${orderId}/items/${itemId}/cancel`, data ?? {}),
  substituteItem: (orderId: string, itemId: string, data: { substituteProductId: string; quantity?: number; reason?: string; pickerNotes?: string }) =>
    api.post(`/admin/orders/${orderId}/items/${itemId}/substitute`, data),
  recalculate: (id: string) => api.post<AdminOrder>(`/admin/orders/${id}/recalculate`),
  /** "Conferido" na diferenca do cupom; false desfaz. */
  reviewReceipt: (id: string, reviewed: boolean) => api.post<AdminOrder>(`/admin/orders/${id}/receipt-review`, { reviewed }),
  getSalesAnalytics: (period = 'week') => api.get<SalesAnalyticsResponse>('/orders/analytics/sales', { params: { period } }),
  getStatusAnalytics: () => api.get<StatusAnalyticsResponse>('/orders/analytics/status'),
  getRevenueAnalytics: () => api.get<RevenueAnalyticsResponse>('/orders/analytics/revenue'),
  // Phase 17
  getCategoryRevenue: () => api.get<CategoryRevenueItem[]>('/orders/analytics/category-revenue'),
  getRevenueHeatmap: () => api.get<RevenueHeatmapPoint[]>('/orders/analytics/heatmap'),
  listSubstitutions: (params?: { from?: string; to?: string; limit?: number }) =>
    api.get<SubstitutionEvent[]>('/admin/orders/audit/substitutions', { params }),
}


export const pickingAPI = {
  getEligibleOrders: (limit = 50) => api.get<AdminOrder[]>('/admin/picking/eligible-orders', { params: { limit } }),
  getTasks: (params?: { status?: string; assignedToId?: string; limit?: number }) =>
    api.get<PickingTask[]>('/admin/picking/tasks', { params }),
  getTask: (id: string) => api.get<PickingTask>(`/admin/picking/tasks/${id}`),
  createTask: (data: { orderId: string; assignedToId?: string; slaDueAt?: string; priority?: number }) =>
    api.post<PickingTask>('/admin/picking/tasks', data),
  createTaskFromOrder: (orderId: string, data?: { assignedToId?: string; slaDueAt?: string; priority?: number }) =>
    api.post<PickingTask>(`/admin/picking/tasks/from-order/${orderId}`, data ?? {}),
  assignTask: (id: string, pickerId: string) =>
    api.post<PickingTask>(`/admin/picking/tasks/${id}/assign`, { pickerId }),
  startTask: (id: string) => api.post<PickingTask>(`/admin/picking/tasks/${id}/start`),
  cancelTask: (id: string) => api.post<PickingTask>(`/admin/picking/tasks/${id}/cancel`),
  pickItem: (taskId: string, itemId: string, data: { quantity: number; finalWeight?: number; barcode?: string; notes?: string }) =>
    api.post<PickingTask>(`/admin/picking/tasks/${taskId}/items/${itemId}/pick`, data),
  markMissing: (taskId: string, itemId: string, data: { reason: string; requestSubstitution?: boolean; notes?: string }) =>
    api.post<{ task: PickingTask; suggestions: AdminProduct[] }>(`/admin/picking/tasks/${taskId}/items/${itemId}/missing`, data),
  substituteItem: (taskId: string, itemId: string, data: { substituteProductId: string; quantity?: number; reason?: string; notes?: string }) =>
    api.post<PickingTask>(`/admin/picking/tasks/${taskId}/items/${itemId}/substitute`, data),
  finishTask: (id: string, data?: { notes?: string }) =>
    api.post<PickingTask>(`/admin/picking/tasks/${id}/finish`, data ?? {}),
  conferenceTask: (id: string, data?: { justification?: string; notes?: string }) =>
    api.post<PickingTask>(`/admin/picking/tasks/${id}/conference`, data ?? {}),
  completePackingChecklist: (id: string, data?: { notes?: string; items?: Array<Record<string, unknown>>; metadata?: Record<string, unknown> }) =>
    api.post<PickingTask>(`/admin/picking/tasks/${id}/packing-checklist`, data ?? {}),
  getPerformance: (params?: { from?: string; to?: string }) =>
    api.get<PickingPerformanceResponse>('/admin/picking/performance', { params }),
}

export const customersAPI = {
  getAll: (search?: string) => api.get<AdminCustomer[]>('/customers', { params: search ? { search } : undefined }),
  getOne: (id: string) => api.get<AdminCustomer>(`/customers/${id}`),
  update: (id: string, data: Partial<Pick<AdminCustomer, 'name' | 'email' | 'whatsapp' | 'cpf'>>) =>
    api.put<AdminCustomer>(`/customers/${id}`, data),
  setBlocked: (id: string, blocked: boolean, reason?: string) =>
    api.patch<{ id: string; name: string; blocked: boolean; blockedReason: string | null }>(`/customers/${id}/block`, { blocked, reason }),
  generateResetLink: (id: string) =>
    api.post<{ resetUrl: string; expiresAt: string }>(`/customers/${id}/reset-link`),
  // Exclusao de conta a pedido do titular (LGPD, 16/10/2026): anonimiza, nao apaga o pedido.
  remove: (id: string) => api.delete<{ id: string; deletedAt: string }>(`/customers/${id}`),
  // Phase 17
  getOriginAnalytics: () => api.get<CustomerOriginItem[]>('/customers/analytics/origin'),
}

type AdminCustomerAddress = NonNullable<AdminCustomer['addresses']>[number]

export interface CustomerRow {
  id: string
  name: string
  cpf: string
  whatsapp: string
  email: string | null
  hasPassword: boolean
  blocked: boolean
  origin: string | null
  createdAt: string
  neighborhood: string | null
  orders: number
  cancelled: number
  spent: number
  avgTicket: number
  lastOrderAt: string | null
  firstOrderAt: string | null
  pushDevices: number
}
export interface CustomerDetail {
  id: string
  name: string
  cpf: string
  whatsapp: string
  email: string | null
  hasPassword: boolean
  blocked: boolean
  blockedReason: string | null
  deletedAt: string | null
  origin: string | null
  createdAt: string
  pushDevices: number
  addresses: AdminCustomerAddress[]
  summary: { orders: number; cancelled: number; spent: number; avgTicket: number; lastOrderAt: string | null; firstOrderAt: string | null }
  orders: Array<{ id: string; dav: string | null; status: string; total: number; createdAt: string; items: number; pickup: boolean }>
  topProducts: Array<{ productId: string; name: string; ean: string; times: number }>
}
/** Clientes no admin (29/09/2026): numeros calculados no servidor. */
export const customersAdminAPI = {
  list: () => api.get<CustomerRow[]>('/admin/customers'),
  detail: (id: string) => api.get<CustomerDetail>(`/admin/customers/${id}`),
  loyalty: (id: string) => api.get<{ clubeFidelidade: boolean; categoria?: { descricao?: string }; ativo?: boolean }>(`/customers/${id}/fidelidade`),
}

export const addressesAPI = {
  update: (customerId: string, addressId: string, data: Partial<Omit<AdminCustomerAddress, 'id' | 'isDefault'>>) =>
    api.put<AdminCustomerAddress>(`/addresses/${customerId}/${addressId}`, data),
  /** Pedido ja feito guarda copia do endereco: excluir nao muda pedido nenhum. */
  remove: (customerId: string, addressId: string) => api.delete(`/addresses/${customerId}/${addressId}`),
}

/** Tela Integracoes (01/10/2026): saude do ERP, catalogo, pedidos sem DAV, cancelamentos e status do caixa. */
export interface IntegrationsOverview {
  days: number
  erp: { status: 'ok' | 'degraded' | 'down'; latencyMs: number | null; detail: string | null }
  catalog: { at: string; products: number | null; synced: number | null; errors: number } | null
  /** Ultima conferencia de alteracoes (de hora em hora). */
  catalogRecent: { at: string; received: number } | null
  orders: {
    total: number
    withDav: number
    withoutDav: Array<{ orderId: string; createdAt: string; customer: string | null; total: number; status: string; failures: number; autoRetry: boolean; reason: string | null }>
  }
  cancellations: {
    ok: number
    failed: Array<{ orderId: string; dav: string | null; customer: string | null; total: number; at: string; reason: string | null }>
    invoiced: Array<{ orderId: string; dav: string | null; customer: string | null; total: number; at: string; reason: string | null }>
  }
  pdvStatus: { events: number; lastAt: string | null }
  modules: Array<IntegrationModuleDescriptor & { configured: boolean | null }>
}

export const integrationsAPI = {
  overview: (days = 30) => api.get<IntegrationsOverview>('/integrations/overview', { params: { days } }),
  resendOrder: (orderId: string) => api.post<{ retried: boolean; success?: boolean; reason?: string }>(`/integrations/orders/${orderId}/resend`),
  retryCancel: (orderId: string) => api.post<{ retried: boolean; success?: boolean; reason?: string }>(`/integrations/orders/${orderId}/cancel-retry`),
  getModules: () => api.get<{ items: IntegrationModuleDescriptor[] }>('/integrations/modules'),
  setModuleEnabled: (key: IntegrationModuleDescriptor['key'], enabled: boolean) =>
    api.patch<IntegrationModuleDescriptor>(`/integrations/modules/${key}`, { enabled }),
  getSolidcomStatus: () => api.get<SolidcomStatusResponse>('/integrations/solidcom/status'),
  getOrderSyncFailures: (params?: {
    limit?: number
    action?: 'SYNC_ORDER_FAILED' | 'SYNC_ORDER_RETRY_FAILED'
    from?: string
    to?: string
  }) => api.get<SolidcomOrderSyncFailuresResponse>('/integrations/solidcom/orders/failures', { params }),
  getOrderSyncFailure: (orderId: string) =>
    api.get<SolidcomOrderSyncFailureDetailResponse>(`/integrations/solidcom/orders/${orderId}/failure`),
  getOrderContract: (orderId: string) =>
    api.get<SolidcomOrderContractPreviewResponse>(`/integrations/solidcom/orders/${orderId}/contract`),
  getOrderContractHistory: (orderId: string, limit = 10) =>
    api.get<SolidcomOrderContractHistoryResponse>(`/integrations/solidcom/orders/${orderId}/contracts`, { params: { limit } }),
  getRemoteOrder: (orderId: string) =>
    api.get<SolidcomRemoteOrderResponse>(`/integrations/solidcom/orders/${orderId}/remote`),
  reconcileOrdersByPeriod: (from: string, to: string) =>
    api.get<SolidcomReconcileResponse>('/integrations/solidcom/orders/period', { params: { from, to } }),
  retryOrderSync: (orderId: string) => api.post(`/integrations/solidcom/orders/${orderId}/retry`),

  getCrmHealth: () => api.get<CrmHealthResponse>('/integrations/crm/health'),
  getFiscalHealth: () => api.get<FiscalHealthResponse>('/integrations/fiscal/health'),
  getCrmContactPreview: (customerId: string) =>
    api.get<CrmContactPreviewResponse>(`/integrations/crm/contact-preview/${customerId}`),
  getCrmContactHistory: (customerId: string, limit = 8) =>
    api.get<CrmContactHistoryResponse>(`/integrations/crm/contact-preview/${customerId}/history`, { params: { limit } }),
  syncCrmContact: (customerId: string) =>
    api.post<CrmSyncResult>(`/integrations/crm/contact-sync/${customerId}`),
  replayCrmContact: (snapshotId: string) =>
    api.post<CrmSyncResult>(`/integrations/crm/contact-replay/${snapshotId}`),
  getFiscalDocumentPreview: (orderId: string) =>
    api.get<FiscalDocumentPreviewResponse>(`/integrations/fiscal/document-preview/${orderId}`),
  getFiscalDocumentHistory: (orderId: string, limit = 8) =>
    api.get<FiscalDocumentHistoryResponse>(`/integrations/fiscal/document-preview/${orderId}/history`, { params: { limit } }),
  emitFiscalDocument: (orderId: string) =>
    api.post<FiscalEmitResult>(`/integrations/fiscal/document-emit/${orderId}`),
  replayFiscalDocument: (snapshotId: string) =>
    api.post<FiscalEmitResult>(`/integrations/fiscal/document-replay/${snapshotId}`),
  getChargePreview: (orderId: string) =>
    api.get<ChargePreviewResponse>(`/integrations/payments/charge-preview/${orderId}`),
  getChargeHistory: (orderId: string, limit = 8) =>
    api.get<ChargeHistoryResponse>(`/integrations/payments/charge-preview/${orderId}/history`, { params: { limit } }),
  chargePayment: (orderId: string) =>
    api.post<ChargeResult>(`/integrations/payments/charge/${orderId}`),
  createPaymentTransaction: (orderId: string, data: {
    provider?: string
    method?: string
    status?: string
    amount?: number
    providerRef?: string
    idempotencyKey?: string
    metadata?: Record<string, unknown>
  }) => api.post<PaymentTransactionLedgerItem>(`/integrations/payments/orders/${orderId}/transaction`, data),
  createPaymentRefund: (data: { orderId: string; transactionId?: string; amount: number; reason: string; providerRef?: string }) =>
    api.post<RefundLedgerItem>('/integrations/payments/refunds', data),
  registerPaymentChargeback: (data: { orderId?: string; transactionId?: string; providerRef?: string; amount: number; reason: string }) =>
    api.post('/integrations/payments/chargebacks', data),
  reconcilePayments: (data: {
    provider?: string
    from: string
    to: string
    dryRun?: boolean
    providerRows?: Array<{ providerRef: string; amount: number; status?: string; metadata?: Record<string, unknown> }>
  }) => api.post<PaymentReconciliationResponse>('/integrations/payments/reconciliation', data),
  replayCharge: (snapshotId: string) =>
    api.post<ChargeResult>(`/integrations/payments/charge-replay/${snapshotId}`),
}

export interface PaymentsOverviewOrder {
  id: string
  dav: string | null
  customer: string | null
  createdAt: string
  status: string
  pickup: boolean
  siteMethod: string
  changeFor: string | null
  /** O que o cliente aprovou no checkout. */
  approved: number
  /** Depois da separacao (peso real, faltas, trocas). */
  total: number
  delivery: number
  discount: number
  pickingAdjust: number
  invoicedAt: string | null
  cancelledInErp: boolean
  /** Cupom do caixa + frete. */
  charged: number | null
  cashierDiff: number | null
  pdv: { cupom: number | null; valorCupom: number | null; caixa: number | null; nfce: string | null; meios: Array<{ descricao: string; valor: number; troco: number }>; formas: string[] } | null
  methodMismatch: boolean
  flags: string[]
}

export interface PaymentsOverview {
  days: number
  summary: {
    orders: number
    approved: number
    final: number
    pickingAdjust: number
    delivery: number
    invoiced: number
    withCupom: number
    charged: number
    cashierDiff: number
    methodMismatch: number
    awaitingCashier: number
    cancelled: number
  }
  byMethod: Array<{ method: string; siteOrders: number; siteValue: number; pdvOrders: number }>
  orders: PaymentsOverviewOrder[]
}

export const paymentsAdminAPI = {
  overview: (days: number) => api.get<PaymentsOverview>('/admin/payments', { params: { days } }),
}

export const cmsAPI = {
  categories: {
    getAll: () => api.get('/cms/categories'),
    /** Tela Departamentos: numeros por departamento e vendas de 30 dias. */
    adminOverview: () => api.get<DepartmentOverview[]>('/cms/categories/admin/overview'),
    update: (id: string, data: any) => api.patch(`/cms/categories/${id}`, data),
  },
  classificationMappings: {
    getAll: () => api.get('/cms/categories/classification-mappings'),
    add: (data: { categoryId: string; classificationLevel: number; classificationValue: string }) =>
      api.post('/cms/categories/classification-mappings', data),
    remove: (id: string) => api.delete(`/cms/categories/classification-mappings/${id}`),
  },
  heroSlides: {
    getAll: () => api.get('/cms/hero-slides'),
    create: (data: any) => api.post('/cms/hero-slides', data),
    update: (id: string, data: any) => api.patch(`/cms/hero-slides/${id}`, data),
    remove: (id: string) => api.delete(`/cms/hero-slides/${id}`),
  },
  promoBanners: {
    getAll: () => api.get('/cms/promo-banners/all'),
    create: (data: any) => api.post('/cms/promo-banners', data),
    update: (id: string, data: any) => api.patch(`/cms/promo-banners/${id}`, data),
    remove: (id: string) => api.delete(`/cms/promo-banners/${id}`),
  },
  storeBanners: {
    getAll: () => api.get('/cms/store-banners/all'),
    create: (data: any) => api.post('/cms/store-banners', data),
    update: (id: string, data: any) => api.patch(`/cms/store-banners/${id}`, data),
    remove: (id: string) => api.delete(`/cms/store-banners/${id}`),
  },
}

export const uploadsAPI = {
  /** preset 'recipe': o servidor devolve 1600x900 (16:9) leve, no formato da pagina da receita. */
  upload: (file: File, preset?: 'recipe') => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post('/uploads', formData, {
      params: preset ? { preset } : undefined,
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
}

export const analyticsAPI = {
  getInsights: () => api.get('/analytics/admin/insights'),
  getSearchInsights: (days = 14, limit = 10) =>
    api.get<SearchInsightsResponse>('/analytics/admin/search-insights', { params: { days, limit } }),
}

export const recipesAPI = {
  listCategories: () => api.get('/recipes/categories'),
  createCategory: (data: { name: string; slug: string; description?: string; active?: boolean; order?: number }) =>
    api.post('/recipes/categories', data),
  updateCategory: (id: string, data: any) => api.put(`/recipes/categories/${id}`, data),
  deleteCategory: (id: string) => api.delete(`/recipes/categories/${id}`),
  list: (page = 1, limit = 20, active?: boolean) =>
    api.get('/recipes', { params: { page, limit, ...(active !== undefined && { active }) } }),
  getById: (slug: string) => api.get(`/recipes/${slug}`),
  create: (data: any) => api.post('/recipes', data),
  update: (id: string, data: any) => api.put(`/recipes/${id}`, data),
  remove: (id: string) => api.delete(`/recipes/${id}`),
}

export const brandAPI = {
  get: () => api.get('/brand'),
  update: (data: {
    storeName?: string
    logoDesktopUrl?: string | null
    logoMobileUrl?: string | null
    primaryColor?: string
    secondaryColor?: string
    freeShippingThreshold?: number | null
    businessHours?: string | null
    specialDates?: string | null
    /** WhatsApp da loja: recebe a mensagem de cada pedido (servidor normaliza para 55+DDD+numero). */
    contactWhatsapp?: string | null
    /** JSON { hidden: string[] } -- blocos da pagina inicial ocultos (Layout do Site). */
    homeLayout?: string | null
  }) => api.put('/brand', data),
}

export interface HomeVitrinesSnapshot {
  contexto?: { perfil?: string; momento?: string; estacaoComercial?: string }
  personalidadeAtiva?: { titulo: string; subtitulo: string; bannerPrincipal?: { headline: string; subheadline: string; ctaTexto: string } }
  carrosseis: Array<{ id: string; titulo: string; subtitulo?: string; linkVerTudo?: string; produtos: unknown[] }>
}

export interface HomeShelfResult {
  shelf: string | null
  adds: number
  orders: number
  revenue: number
}

/** Tudo que a tela Layout do Site le -- as mesmas rotas publicas que a pagina inicial usa. */
export const homeLayoutAPI = {
  vitrines: () => api.get<HomeVitrinesSnapshot>('/cms/categories/home-vitrines'),
  banners: () => api.get<Array<{ id: string; slot: string; title?: string | null; name?: string | null; pages?: string | null }>>('/cms/store-banners'),
  sponsored: () => api.get<Array<{ id: string; title: string; products: unknown[] }>>('/cms/sponsored-shelves'),
  recipes: () => api.get<{ data: unknown[]; total?: number; meta?: { total?: number } }>('/recipes', { params: { page: 1, limit: 8 } }),
  offers: () => api.get<Array<{ id: string; price: number; promotionalPrice?: number | null }>>('/products/promotions'),
  campaigns: () => api.get<Array<{ id: string; name: string; active: boolean; startDate: string; endDate: string; highlightInHome: boolean; items: unknown[] }>>('/promotions/campaigns'),
  setCampaignHighlight: (id: string, highlightInHome: boolean) => api.patch(`/promotions/campaigns/${id}`, { highlightInHome }),
  results: (days: number) => api.get<{ days: number; trackingSince: string | null; shelves: HomeShelfResult[] }>('/admin/intelligence/home-shelves', { params: { days } }),
}

export interface DeliveryZone {
  id: string
  name: string
  type: 'CEP_RANGE' | 'GEO_POLYGON'
  cepStart: string | null
  cepEnd: string | null
  polygonGeoJSON: string | null
  // Decimal do Prisma chega como string no JSON; declarar `number` fazia o
  // toLocaleString silenciosamente ignorar a formatacao de moeda.
  fee: number | string
  freeAbove: number | string | null
  active: boolean
  priority: number
  createdAt: string
  updatedAt: string
  /** Pedidos validos com esta zona nos ultimos 90 dias. */
  orders90d?: number
  revenue90d?: number
}

export interface DeliveryZonePayload {
  name: string
  type?: 'CEP_RANGE' | 'GEO_POLYGON'
  cepStart?: string
  cepEnd?: string
  polygonGeoJSON?: string | null
  fee: number
  freeAbove?: number | null
  active?: boolean
  priority?: number
}

export interface Driver {
  id: string
  name: string
  phone?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export interface DeliveryRoute {
  id: string
  driverId?: string | null
  status: string
  startsAt?: string | null
  completedAt?: string | null
  driver?: Driver | null
  stops: Array<{ id: string; orderId: string; sequence: number; status: string; eta?: string | null; deliveredAt?: string | null; order?: { erpDav: string | null } | null }>
}

export const deliveryAPI = {
  listZones: () => api.get<DeliveryZone[]>('/delivery/zones'),
  createZone: (data: DeliveryZonePayload) => api.post<DeliveryZone>('/delivery/zones', data),
  updateZone: (id: string, data: Partial<DeliveryZonePayload>) =>
    api.patch<DeliveryZone>(`/delivery/zones/${id}`, data),
  deleteZone: (id: string) => api.delete(`/delivery/zones/${id}`),
  calculate: (cep?: string, lat?: number, lng?: number) =>
    api.get('/delivery/calculate', {
      params: {
        ...(cep ? { cep } : {}),
        ...(lat != null ? { lat } : {}),
        ...(lng != null ? { lng } : {}),
      },
    }),
  testZone: (data: { cep?: string; lat?: number; lng?: number; subtotal?: number }) =>
    api.post<{ calculation: any; matches: Array<{ id: string; name: string; fee: number; priority: number; matchedBy: 'CEP' | 'POLYGON' }> }>('/delivery/zones/test', data),
  checkOverlap: (data: { id?: string; type: string; cepStart?: string | null; cepEnd?: string | null; polygonGeoJSON?: string | null }) =>
    api.post<{ overlaps: Array<{ id: string; name: string; reason: string }> }>('/delivery/zones/overlap-check', data),
  // Tabela de frete por localidade (30/09/2026): o que o cliente paga ao digitar o CEP.
  listPoints: () => api.get<DeliveryPoint[]>('/delivery/points'),
  createPoint: (data: DeliveryPointPayload) => api.post<DeliveryPoint>('/delivery/points', data),
  updatePoint: (id: string, data: Partial<DeliveryPointPayload> & { applySuggestion?: boolean; dismissSuggestion?: boolean }) =>
    api.patch<DeliveryPoint>(`/delivery/points/${id}`, data),
  deletePoint: (id: string) => api.delete(`/delivery/points/${id}`),
  applyAllSuggestions: () => api.post<{ applied: number }>('/delivery/points/apply-suggestions'),
}

export interface DeliveryPoint {
  id: string
  code: string
  locality: string
  cep: string | null
  fee: number
  freeAbove: number | null
  /** Taxa digitada na tela antiga em 24/09/2026 e nunca aplicada. */
  suggestedFee: number | null
  direction: string | null
  minutes: number | null
  km: number | null
  reference: string | null
  active: boolean
}

export type DeliveryPointPayload = {
  locality: string
  cep: string | null
  fee: number
  freeAbove: number | null
  minutes: number | null
  reference: string | null
  active: boolean
}

export const fulfillmentAPI = {
  listDrivers: () => api.get<Driver[]>('/admin/fulfillment/drivers'),
  createDriver: (data: { name: string; phone?: string; status?: 'ACTIVE' | 'INACTIVE' }) =>
    api.post<Driver>('/admin/fulfillment/drivers', data),
  listRoutes: (params?: { status?: string }) => api.get<DeliveryRoute[]>('/admin/fulfillment/routes', { params }),
  createRoute: (data: { driverId?: string; startsAt?: string }) =>
    api.post<DeliveryRoute>('/admin/fulfillment/routes', data),
  addStop: (routeId: string, data: { orderId: string; sequence?: number; eta?: string }) =>
    api.post<DeliveryRoute>(`/admin/fulfillment/routes/${routeId}/stops`, data),
  startRoute: (routeId: string) => api.post<DeliveryRoute>(`/admin/fulfillment/routes/${routeId}/start`),
  updateStopStatus: (routeId: string, stopId: string, data: { status: string; notes?: string }) =>
    api.post<Record<string, unknown>>(`/admin/fulfillment/routes/${routeId}/stops/${stopId}/status`, data),
  completeRoute: (routeId: string) => api.post<DeliveryRoute>(`/admin/fulfillment/routes/${routeId}/complete`),
  getDriverPerformance: (params?: { from?: string; to?: string }) =>
    api.get<DriverPerformanceResponse>('/admin/fulfillment/drivers/performance', { params }),
}

export interface DriverPerformanceResponse {
  period: { from: string; to: string }
  totals: { routes: number; completed: number }
  drivers: Array<{
    driverId: string
    driverName: string
    routesCompleted: number
    stopsDelivered: number
    stopsFailed: number
    avgDeliveryMinutes: number
  }>
}

export interface SubstitutionEvent {
  id: string
  orderId: string
  createdAt: string
  actorType: string
  actorId: string | null
  actorName: string | null
  payload: {
    sourceOrderItemId?: string
    sourceProductName?: string
    substituteProductName?: string
    reason?: string
    [key: string]: unknown
  }
}

/** Tela Antifraude (01/10/2026). */
export interface FraudOverview {
  since: string
  until: string
  summary: { assessed: number; high: number; medium: number; pendingReview: number; denied: number; linkedAccounts: number; blocked: number; autoBlocked: number }
  riskOrders: Array<{
    id: string
    erpDav: string | null
    total: number
    status: string
    createdAt: string
    riskScore: number | null
    riskLevel: 'HIGH' | 'MEDIUM' | 'LOW' | null
    riskReasons: string[] | null
    riskReviewedAt: string | null
    customer: { id: string; name: string; blocked: boolean } | null
  }>
  clusters: Array<{
    via: string[]
    coupons: number
    accounts: Array<{ customerId: string; name: string; cpf: string; whatsapp: string; blocked: boolean; createdAt: string | null; orders: number; coupons: number }>
  }>
  events: Array<{ id: string; kind: string; label: string; customerId: string | null; customer: string | null; orderId: string | null; at: string; attempt: string | null }>
  blocked: Array<{ customerId: string; name: string; reason: string | null; at: string; identifiers: number }>
  // Bloqueio automático de aparelho/rede (escalonamento, 21/10/2026): sem cliente vinculado, por isso separado de `blocked`.
  autoBlocks: Array<{ id: string; kind: string; value: string; reason: string | null; automatic: boolean; expiresAt: string | null; at: string }>
}

export const fraudAPI = {
  // Periodo fixo (dias) ou calendario (from/to, AAAA-MM-DD) -- 16/10/2026.
  overview: (opts: { days?: number } | { from: string; to: string }) =>
    api.get<FraudOverview>('/admin/fraud', { params: 'from' in opts ? { from: opts.from, to: opts.to } : { days: opts.days ?? 30 } }),
  review: (orderId: string) => api.post(`/admin/fraud/orders/${orderId}/review`),
  block: (customerId: string, reason?: string) => api.post(`/admin/fraud/customers/${customerId}/block`, { reason }),
  unblock: (customerId: string) => api.delete(`/admin/fraud/customers/${customerId}/block`),
  removeBlock: (id: string) => api.delete(`/admin/fraud/blocks/${id}`),
}

export interface AdminNotification {
  id: string
  type: 'ORDER_UPDATE' | 'PROMO' | 'CAMPAIGN'
  title: string
  body: string
  customerId?: string
  read: boolean
  createdAt: string
}

export interface NotificationDispatch {
  title: string
  body: string
  type: string
  productId: string | null
  imageUrl: string | null
  sentAt: string
  /** Quantos clientes receberam a notificacao no app. */
  recipients: number
  reads: number
  /** Leitura no app -- NAO e entrega do push, que hoje nao e registrada. */
  readRate: number
  /** Clicaram no aviso (registrado desde 29/09/2026). */
  opened: number
  /** Pedidos do mesmo cliente em ate 48 h depois do aviso. */
  orders: number
  revenue: number
  source: 'MANUAL' | 'AUTO' | 'SCHEDULED' | 'ORDER' | 'CART' | null
}

export interface AutoOfferSettings {
  enabled: boolean
  minDiscount: number
  maxPerWeek: number
  sendHours: string
  lastRunAt: string | null
  lastRunSummary: { at: string; candidates: number; customers: number; sent: number; products: number } | null
}
export interface AutoOfferPick {
  customerId: string
  customerName: string
  productId: string
  productName: string
  category: string
  discount: number
  score: number
  reason: string
  title: string
  body: string
}
/** Avisos automaticos de oferta: algoritmo proprio (29/09/2026). */
export const autoOffersAPI = {
  overview: () =>
    api.get<{
      settings: AutoOfferSettings
      subscribers: number
      stats: Array<{ source: string; sent: number; opened: number; orders: number; revenue: number }>
      departments: Array<{ category: string; weight: number; sent: number; opened: number }>
    }>('/notifications/admin/auto-offers'),
  update: (data: Partial<Pick<AutoOfferSettings, 'enabled' | 'minDiscount' | 'maxPerWeek' | 'sendHours'>>) =>
    api.patch<AutoOfferSettings>('/notifications/admin/auto-offers', data),
  preview: () => api.get<{ candidates: number; customers: number; picks: AutoOfferPick[] }>('/notifications/admin/auto-offers/preview'),
  run: () => api.post<{ skipped?: boolean; reason?: string; sent?: number; products?: number }>('/notifications/admin/auto-offers/run'),
}

export interface IntelligenceFunnel {
  visitors: number
  viewed: number
  carted: number
  checkout: number
  bots: number
  orders: number
  revenue: number
  ticket: number
}
export interface IntelligenceProduct {
  id: string
  name: string
  ean: string
  views: number
  adds: number
  sold: number
}
export interface IntelligenceResponse {
  days: number
  funnel: { current: IntelligenceFunnel; previous: IntelligenceFunnel }
  search: { total: number; top: Array<{ term: string; total: number; empty: number; last: string }>; noResult: Array<{ term: string; total: number; empty: number; last: string }> }
  products: { topSold: IntelligenceProduct[]; lookNoBuy: IntelligenceProduct[]; abandoned: IntelligenceProduct[] }
  heatmap: Array<{ dow: number; hour: number; n: number }>
  customers: { buyers: number; firstTime: number; returning: number; boughtTwiceInPeriod: number }
}
export interface SearchCheck {
  term: string
  total: number
  sample: string[]
  diagnosis: { inCatalog: number; examples: Array<{ name: string; reason: string }> } | null
}
/** Saude da busca: confere termos agora e gerencia sinonimos (29/09/2026). */
export const searchHealthAPI = {
  check: (terms: string[]) => api.post<SearchCheck[]>('/admin/search/check', { terms }),
  synonyms: () => api.get<Array<{ id: string; term: string; equivalents: string[] }>>('/admin/search/synonyms'),
  addSynonym: (term: string, equivalents: string[]) => api.post('/admin/search/synonyms', { term, equivalents }),
  removeSynonym: (id: string) => api.delete(`/admin/search/synonyms/${id}`),
}

export const intelligenceAPI = {
  get: (days: number) => api.get<IntelligenceResponse>('/admin/intelligence', { params: { days } }),
}

/** Fila de envios (02/10/2026): tudo que sai com hora marcada. */
export type QueueOrigin = 'MANUAL' | 'ENCARTE_INICIO' | 'ENCARTE_FIM' | 'OFERTA' | 'CARRINHO'
export type QueueStatus = 'SCHEDULED' | 'PENDING_APPROVAL' | 'SENDING' | 'SENT' | 'CANCELLED' | 'SKIPPED' | 'FAILED'
export interface QueueItem {
  id: string
  origin: QueueOrigin
  status: QueueStatus
  type: string
  title: string
  body: string
  url: string | null
  imageUrl: string | null
  productId: string | null
  sendAt: string
  effectiveSendAt: string
  expiresAt: string | null
  respectHours: boolean
  audienceLabel: string | null
  audience: { total: number | null; withPush: number | null }
  meta: {
    campaignId?: string
    erpCampaignId?: number | null
    campaign?: string
    erpName?: string
    offers?: number
    /** Encarte: quantos itens tem. Carrinho: os itens de maior valor. */
    items?: number | Array<{ name: string; quantity: number }>
    nearExpiry?: boolean
    customerId?: string
    customer?: string
    snapshotAt?: string
    itemCount?: number
    subtotal?: number
    slot?: string
    product?: string
    discount?: number
    reasons?: Record<string, number>
    customers?: Array<{ id: string; name: string; reason: string }>
  } | null
  note: string | null
  edited: { at: string; by: string | null } | null
  approved: { at: string; by: string | null } | null
  cancelled: { at: string; by: string | null } | null
  sentAt: string | null
  sentCount: number | null
  opened: number | null
  editable: boolean
  canRestore: boolean
}
export interface QueueSettings {
  encarteEnabled: boolean
  encarteApproval: boolean
  offerEnabled: boolean
  offerApproval: boolean
  offerSendHours: string
  cartEnabled: boolean
  cartApproval: boolean
  cartDelayMinutes: number
  cartTitle: string
  cartBody: string
  cartImage: boolean
  cartMinTotal: number
  cartCooldownDays: number
}
export interface QueueResponse {
  now: string
  store: { open: boolean; closesAt: string | null; opensAt: string | null }
  settings: QueueSettings
  /** Lembrete de carrinho, ultimos 30 dias: viraram pedido em ate 48 h. */
  cartStats: { sent: number; opened: number; recovered: number; revenue: number }
  audience: { customers: number; withPush: number }
  upcoming: QueueItem[]
  recent: QueueItem[]
}
export const notificationQueueAPI = {
  list: (refresh = false) => api.get<QueueResponse>('/notifications/admin/queue', { params: refresh ? { refresh: 1 } : {} }),
  edit: (id: string, data: { title?: string; body?: string; url?: string | null; sendAt?: string; imageUrl?: string | null }) =>
    api.patch(`/notifications/admin/queue/${id}`, data),
  approve: (id: string) => api.post(`/notifications/admin/queue/${id}/approve`),
  cancel: (id: string) => api.post(`/notifications/admin/queue/${id}/cancel`),
  restore: (id: string) => api.post(`/notifications/admin/queue/${id}/restore`),
  sendNow: (id: string) => api.post<{ sent: boolean; status: QueueStatus; note: string | null; sentCount: number | null }>(`/notifications/admin/queue/${id}/send-now`),
  retry: (id: string) => api.post(`/notifications/admin/queue/${id}/retry`),
  settings: (data: Partial<Omit<QueueSettings, 'offerSendHours'>>) => api.patch<QueueResponse>('/notifications/admin/queue/settings', data),
}

/** Nome do encarte que o cliente ve (02/10/2026). No ERP o nome nao muda. */
export interface EncarteNameRow {
  key: string
  /** Nome como veio do ERP (com acento e filial). */
  erpName?: string
  customerName: string
  hasRule: boolean
  nearExpiry: boolean
}
export const encarteNamesAPI = {
  list: () => api.get<{ rules: Array<{ key: string; customerName: string; nearExpiry: boolean }>; erpNames: EncarteNameRow[] }>('/promotions/campaigns/name-rules'),
  save: (data: { key: string; customerName: string; nearExpiry: boolean }) => api.put('/promotions/campaigns/name-rules', data),
  remove: (key: string) => api.delete(`/promotions/campaigns/name-rules/${encodeURIComponent(key)}`),
}

export const notificationsAdminAPI = {
  broadcast: (data: {
    type: 'PROMO' | 'CAMPAIGN'
    title: string
    body: string
    customerId?: string
    /** Foto grande no balao da notificacao. */
    imageUrl?: string
    /** Destino do clique: vira /produto/<id>. Sem ele, o clique abre a home. */
    productId?: string
    /** Replica o destino do banner escolhido. Vence productId quando os dois vierem. */
    bannerId?: string
    /** Segmentacao (JON-2): ignorados quando customerId vier preenchido. */
    inactiveDays?: number
    purchasedCategory?: string
    /** ISO datetime opcional: no futuro, agenda em vez de mandar na hora. */
    sendAt?: string
  }) => api.post('/notifications/admin/broadcast', data),
  segmentCount: (params: { inactiveDays?: number; purchasedCategory?: string }) =>
    api.get<{ count: number }>('/notifications/admin/broadcast/segment-count', { params }),
  history: (params?: { limit?: number; offset?: number; type?: string }) =>
    api.get<{ hasMore: boolean; items: NotificationDispatch[] }>('/notifications/admin/history', { params }),
  historyCounts: () => api.get<Record<string, number>>('/notifications/admin/history/counts'),
}

export interface CouponPromotion {
  id: string
  name: string
  status: string
  startsAt: string
  endsAt: string
  rules: Array<{ condition: Record<string, unknown>; effect: Record<string, unknown> }>
  coupons: Array<{ id: string; code: string; maxUses: number | null; maxUsesPerCustomer: number | null; status: string }>
  _count: { usages: number }
  /** Pedidos validos que usaram (cancelado devolve) e desconto concedido. */
  stats?: { uses: number; discount: number }
}

export const couponsAdminAPI = {
  list: () => api.get<CouponPromotion[]>('/admin/promotions'),
  create: (data: {
    name: string
    couponCode: string
    /** 'PERCENT_OFF' | 'FIXED_OFF' -- vira o `effect.type` lido pelo PricingService. */
    effect: { type: 'PERCENT_OFF' | 'FIXED_OFF' | 'FREE_SHIPPING'; percent?: number; amount?: number; maxDiscount?: number }
    condition?: { minSubtotal?: number; firstOrderOnly?: boolean }
    /** Ausente = vale a partir de agora. Futuro = so passa a validar no checkout dai. */
    startsAt?: string
    endsAt?: string
    maxUses?: number
    maxUsesPerCustomer?: number
    status?: 'ACTIVE' | 'DRAFT'
  }) => api.post<CouponPromotion>('/admin/promotions', data),
  update: (id: string, data: Partial<{
    name: string
    couponCode: string
    effect: { type: 'PERCENT_OFF' | 'FIXED_OFF' | 'FREE_SHIPPING'; percent?: number; amount?: number; maxDiscount?: number }
    condition: { minSubtotal?: number; firstOrderOnly?: boolean }
    startsAt: string
    endsAt: string
    maxUses: number | null
    maxUsesPerCustomer: number | null
    status: 'ACTIVE' | 'DRAFT' | 'INACTIVE'
    couponStatus: 'ACTIVE' | 'INACTIVE'
  }>) => api.patch<CouponPromotion>(`/admin/promotions/${id}`, data),
  remove: (id: string) => api.delete<{ success: boolean }>(`/admin/promotions/${id}`),
}

export interface SponsoredShelfProduct {
  id: string
  name: string
  ean: string
  price?: number
  promotionalPrice?: number | null
}

type ShelfMoney = { orders: number; units: number; revenue: number }

export interface SponsoredShelfAdmin {
  id: string
  title: string
  sponsorName: string | null
  active: boolean
  priority: number
  startDate: string | null
  endDate: string | null
  /** hiddenReason: por que a loja nao mostra o produto (null = aparece). */
  items: Array<{ product: SponsoredShelfProduct; hiddenReason: string | null }>
  report: {
    impressions: number
    adds: number
    orders: number
    revenue: number
    /** Vendas dos produtos da vitrine no periodo x periodo anterior do mesmo tamanho. */
    sales: { from: string; to: string; current: ShelfMoney; previous: ShelfMoney } | null
  }
}

/** JON-204: vitrine de fornecedor/parceria, sem depender de encarte (ERP). */
export interface MostruarioMetricas {
  filialId: number
  nomeFilial: string
  atualizadoEm: string
  tempoProcessamentoMs: number
  resumo: {
    totalMixCurado: number
    totalAtivosNoSite: number
    tier1PresencaGarantida: number
    tier2CaudaLongaAtiva: number
    tier3OcultosPreventivos: number
    tier3MortosExpurgados: number
    emQuarentenaPicking: number
  }
  impactoOperacional: {
    produtosSalvosDoEstoqueNegativo: number
    percentualCatalogoGarantido: number
    percentualCaudaLongaAtiva: number
  }
  topDepartamentosGarantidos: Array<{ departamento: string; totalItens: number; itensSalvos: number }>
}

export interface MostruarioProduto {
  cdProduto: number
  sku: string
  nome: string
  marca: string
  departamento: string
  categoria: string
  precoVenda: number
  precoNormal?: number
  estoqueERP: number
  vezesVendidoPDV48h: number
  vezesVendidoPDV30d?: number
  ultimaVendaPDV?: string | null
  totalCortesPicking48h: number
  ultimoCortePicking: string | null
  scorePresencaReal: number
  tier: string
  syncOption: string
  disponivel: boolean
  emQuarentena: boolean
  motivoClassificacao: string
  salvoDoEstoqueNegativo: boolean
  desbloqueadoManualmente: boolean
}

/** JON-205 (22/09/2026): governanca do Mostruario Inteligente (v1.18.0, AEF-048). */
export const mostruarioAdminAPI = {
  getMetricas: (filialId = 1) => api.get<MostruarioMetricas>('/integrations/antenorapi/mostruario/metricas', { params: { filialId } }),
  getQuarentena: (filialId = 1) => api.get<MostruarioProduto[]>('/integrations/antenorapi/mostruario/quarentena', { params: { filialId } }),
  getProdutosSalvos: (filialId = 1) => api.get<MostruarioProduto[]>('/integrations/antenorapi/mostruario/produtos-salvos', { params: { filialId } }),
  desbloquear: (data: { cdProduto: number; filialId?: number; motivo: string }) =>
    api.post('/integrations/antenorapi/mostruario/desbloquear', data),
  recalcular: (filialId = 1) => api.post('/integrations/antenorapi/mostruario/recalcular', null, { params: { filialId } }),
}

export const sponsoredShelvesAdminAPI = {
  list: () => api.get<SponsoredShelfAdmin[]>('/admin/sponsored-shelves'),
  create: (data: { title: string; sponsorName?: string; active?: boolean; priority?: number; startDate?: string | null; endDate?: string | null; productIds?: string[] }) =>
    api.post<SponsoredShelfAdmin>('/admin/sponsored-shelves', data),
  update: (id: string, data: Partial<{ title: string; sponsorName: string; active: boolean; priority: number; startDate: string | null; endDate: string | null; productIds: string[] }>) =>
    api.patch<SponsoredShelfAdmin>(`/admin/sponsored-shelves/${id}`, data),
  remove: (id: string) => api.delete<{ success: boolean }>(`/admin/sponsored-shelves/${id}`),
}

export interface StaffMember {
  id: string
  email: string
  name: string
  role: string
  moduleAccess: string[]
  permissions: string[]
  active: boolean
  createdAt: string
  lastSeenAt?: string | null
}

export interface PermissionCatalogItem {
  key: string
  description: string | null
}

export const staffAPI = {
  list: () => api.get<StaffMember[]>('/auth/staff'),
  listPermissions: () => api.get<PermissionCatalogItem[]>('/auth/permissions'),
  create: (data: { email: string; name: string; password: string; role: string; moduleAccess?: string[]; permissions?: string[] }) =>
    api.post('/auth/register', data),
  update: (id: string, data: { name?: string; email?: string; role?: string; password?: string; moduleAccess?: string[]; permissions?: string[] }) =>
    api.patch<StaffMember>(`/auth/staff/${id}`, data),
  toggleActive: (id: string) =>
    api.post<StaffMember>(`/auth/staff/${id}/toggle-active`),
}

// Painel inicial (29/09/2026): um unico endpoint, tudo calculado no servidor.
export type OverviewPeriod = 'day' | 'week' | 'month' | 'custom'
export interface OverviewKpis {
  revenue: number
  orders: number
  avgTicket: number
  cancelRate: number
}
export interface AdminOverview {
  period: OverviewPeriod
  range: { from: string; to: string; prevFrom: string; prevTo: string }
  generatedAt: string
  operation: {
    active: number
    stages: Array<{ key: string; label: string; count: number }>
    alerts: Array<{ orderId: string; code: string; customer: string; message: string; minutes: number }>
    alertCount: number
  }
  results: {
    current: OverviewKpis & { newCustomers: number; returningCustomers: number }
    previous: OverviewKpis
    bucket: 'hour' | 'day'
    series: Array<{ label: string; revenue: number; orders: number }>
    ordersByHour: number[]
  }
  site: {
    funnel: Array<{ key: string; label: string; value: number }>
    conversion: { current: number; previous: number }
    searches: number
    searchesWithoutResult: Array<{ term: string; count: number }>
  }
  products: {
    topSold: Array<{ name: string; revenue: number; orders: number }>
    viewedNotBought: Array<{ name: string; views: number; carts: number }>
    ruptures: Array<{ name: string; missing: number; substituted: number }>
  }
}
export interface CheckupLast {
  at: string
  results: Array<{ name: string; ok: boolean; detail: string }>
}
export const overviewAPI = {
  // Personalizado (period='custom') exige from/to, AAAA-MM-DD (16/10/2026).
  get: (period: OverviewPeriod, range?: { from: string; to: string }) =>
    api.get<AdminOverview>('/admin/overview', { params: period === 'custom' && range ? { period, from: range.from, to: range.to } : { period } }),
  lastCheckup: () => api.get<CheckupLast | null>('/admin/checkup/last'),
}

// Acompanhamento da separacao (29/09/2026).
export interface PickingSupervision {
  generatedAt: string
  period: 'day' | 'week'
  waiting: Array<{ orderId: string; code: string; dav?: string | null; customer: string; minutes: number; late: boolean; items: number }>
  picking: Array<{
    taskId: string
    orderId: string
    code: string
    dav?: string | null
    customer: string
    pickerId?: string | null
    pickerPersonId?: string | null
    picker: string | null
    waitingCustomer: boolean
    minutes: number
    late: boolean
    itemsDone: number
    itemsTotal: number
    missing: number
    substituted: number
  }>
  sentToCashier: number
  team: Array<{ pickerId: string; picker: string; orders: number; avgMinutes: number | null; items: number; missingRate: number }>
  pickers: Array<{ id: string; name: string }>
}
/** Nomes que o app de separacao mostra em "Quem vai separar?" (30/12/2026). */
export interface PickerPerson {
  id: string
  name: string
  active: boolean
  /** Codigo de vendedor no Solidcon; sem ele o nome nao vai para la. */
  erpCode?: number | null
}
/** `notice`: algo que a loja precisa saber sobre o cadastro no Solidcon. */
type PickerPersonSaved = PickerPerson & { notice?: string | null }
export const pickerPeopleAPI = {
  list: () => api.get<PickerPerson[]>('/admin/picking/people'),
  create: (name: string) => api.post<PickerPersonSaved>('/admin/picking/people', { name }),
  createSeller: (id: string) => api.post<PickerPersonSaved>(`/admin/picking/people/${id}/erp-seller`),
  update: (id: string, data: { name?: string; active?: boolean; erpCode?: number | null }) => api.put<PickerPersonSaved>(`/admin/picking/people/${id}`, data),
  remove: (id: string) => api.delete(`/admin/picking/people/${id}`),
  /** Diz ou corrige quem separou um pedido. */
  identify: (taskId: string, personId: string) => api.post(`/admin/picking/tasks/${taskId}/identify`, { personId }),
}
/** Comissao de quem separa: percentual sobre o cupom, sem frete (JON-290). */
export interface CommissionReport {
  month: string
  enabled: boolean
  /** Desde quando esta ligada; nulo se desligada. */
  since: string | null
  defaultPercent: number
  people: Array<{
    personId: string
    name: string
    active: boolean
    exists: boolean
    percent: number
    orders: number
    sales: number
    commission: number
    lines: Array<{ percent: number; sales: number; commission: number }>
    items: Array<{ orderId: string; dav: string | null; at: string; value: number; percent: number }>
    erpCode: number | null
    erpPending: boolean
  }>
  unnamed: Array<{ orderId: string; dav: string | null; at: string; value: number }>
  waitingReceipt: number
  totals: { orders: number; sales: number; commission: number }
}
export const pickerCommissionAPI = {
  report: (month: string) => api.get<CommissionReport>('/admin/picking/commission', { params: { month } }),
  setPercent: (percent: number, personId?: string) => api.put('/admin/picking/commission/percent', { percent, ...(personId && { personId }) }),
  setEnabled: (enabled: boolean) => api.put('/admin/picking/commission/enabled', { enabled }),
}
export const pickingSupervisionAPI = {
  get: (period: 'day' | 'week') => api.get<PickingSupervision>('/admin/picking/supervision', { params: { period } }),
}

// Acompanhamento de entregas e retiradas (29/09/2026).
type DeliveryRow = { orderId: string; code: string; dav?: string | null; customer: string; minutes: number }
export interface DeliverySupervision {
  generatedAt: string
  period: 'day' | 'week'
  ready: Array<DeliveryRow & { neighborhood: string; items: number }>
  onRoute: Array<DeliveryRow & { neighborhood: string; driver: string; stopStatus: string }>
  failed: Array<DeliveryRow & { neighborhood: string; driver: string; reason: string }>
  pickups: DeliveryRow[]
  deliveredToday: number
  team: Array<{ driver: string; delivered: number; failed: number; avgMinutes: number | null }>
  drivers: Array<{ id: string; name: string }>
}
export const deliverySupervisionAPI = {
  get: (period: 'day' | 'week') => api.get<DeliverySupervision>('/admin/fulfillment/supervision', { params: { period } }),
  assign: (orderId: string, driverId: string) => api.post(`/admin/fulfillment/deliveries/${orderId}/assign`, { driverId }),
  retry: (orderId: string) => api.post(`/admin/fulfillment/deliveries/${orderId}/retry`),
}
