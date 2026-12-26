import { getDeviceId } from '../utils/device'
import { getFingerprint, isAutomated } from '../utils/fingerprint'
import axios from 'axios'
import type { Order } from '../types'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001'

export const resolveApiUrl = (value?: string | null) => {
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith('/branding/')) return value
  return `${API_URL}${value.startsWith('/') ? value : `/${value}`}`
}

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

export interface WhatsAppDispatch {
  channel: 'whatsapp_web'
  to: string
  body: string
  url: string
}

export interface CreatedOrderResponse {
  order: Order
  whatsapp: WhatsAppDispatch | null
}

export interface BackendCartItem {
  id: string
  cartId: string
  productId: string
  quantity: number
  notes?: string | null
  allowSubstitution: boolean
}

export interface BackendCart {
  id: string
  tenantId: string
  storeId: string
  customerId?: string | null
  deviceId?: string | null
  status: string
  items: BackendCartItem[]
}

export interface CheckoutDeliveryPayload {
  mode?: string
  cep?: string
  zipCode?: string
  addressId?: string
  windowStart?: string
  windowEnd?: string
}

export interface CheckoutQuoteResponse {
  session: {
    id: string
    status: string
    orderId?: string | null
  }
  cart: BackendCart
  price: {
    subtotal: number
    deliveryAmount: number
    discountAmount: number
    total: number
    appliedPromotions?: unknown[]
  }
  delivery: {
    mode: string
    fee: number | null
    rawFee: number | null
    freeAbove: number | null
    zoneName: string | null
    outOfArea: boolean
    slot: { windowStart: string | null; windowEnd: string | null }
  }
  stock: {
    allAvailable: boolean
    unavailableItems: Array<{ productId: string; requested: number; available: number; reason?: 'FORA_DO_DIA' | 'INDISPONIVEL'; message?: string }>
    items: Array<{
      productId: string
      requested: number
      available: number
      inStock: boolean
      allowSubstitution: boolean
      substitutionStatus: 'ACCEPTED' | 'DECLINED'
    }>
  }
  canConfirm: boolean
  blockers: string[]
}

export interface CheckoutConfirmResponse extends CreatedOrderResponse {
  session: CheckoutQuoteResponse['session']
  reused?: boolean
}

export interface CreateOrderPayload {
  customerId: string
  items: Array<{ productId: string; quantity: number }>
  idempotencyKey: string
  paymentMethod?: string
  delivery?: number
  discount?: number
  couponCode?: string
  notes?: string
  changeAmount?: string
  deviceId?: string
  deliveryAddressId?: string
}

export interface CouponValidationResult {
  valid: boolean
  code: string
  message: string
  discountAmount: number
}

export interface CreateProductPayload {
  ean: string
  name: string
  alternativeDescription?: string
  price: number
  promotionalPrice?: number
  stock?: number
  isFractional?: boolean
  unit?: string
  badges?: string
}

export interface CreateCustomerPayload {
  name: string
  cpf: string
  whatsapp: string
  email?: string
}

export interface RegisterPayload {
  name: string
  email: string
  cpf: string
  whatsapp: string
  password: string
  origin?: string
}

export interface GuestCheckoutPayload {
  name: string
  whatsapp: string
  cpf?: string
  email?: string
}

export interface CreateAddressPayload {
  street: string
  number: string
  complement?: string | null
  neighborhood: string
  city: string
  state: string
  zipCode: string
  isDefault?: boolean
  locality?: string | null
  deliveryPointCode?: string | null
}

type RetryableConfig = {
  _retryCount?: number
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Add token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  // Antifraude (01/10/2026): aparelho, impressao digital e sinal de robo nas
  // escritas (cadastro, login, carrinho, fechamento). Nas leituras (GET) nao:
  // cabecalho proprio faria o navegador consultar o CORS antes de cada listagem.
  if (config.method && !['get', 'head'].includes(config.method.toLowerCase())) {
    config.headers['X-Device-Id'] = getDeviceId()
    const fp = getFingerprint()
    if (fp) config.headers['X-Device-Fp'] = fp
    if (isAutomated()) config.headers['X-Device-Bot'] = '1'
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = (error.config || {}) as RetryableConfig
    const status = error.response?.status
    const requestUrl = String(error.config?.url || '')
    const isAuthEndpoint = requestUrl.includes('/auth/customer/login') || requestUrl.includes('/auth/customer/register')
    const hasResponse = !!error.response
    // Só retry em erros 5xx ou falta de response (network timeout)
    const shouldRetryNetworkOrServer = !hasResponse || (status >= 500 && status < 600)

    if (shouldRetryNetworkOrServer) {
      const retryCount = config._retryCount || 0
      // Max 1 retry com delay mais curto: 500ms base
      if (retryCount < 1) {
        config._retryCount = retryCount + 1
        const delayMs = 500
        await sleep(delayMs)
        return api.request({ ...(error.config || {}), ...config })
      }
    }

    if (status === 401 && !isAuthEndpoint) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      if (window.location.pathname !== '/entrar') {
        // Leva junto a pagina onde o cliente estava. Antes ia direto pra
        // /login e a navegacao se perdia: quem estava no meio do checkout
        // voltava pra tela de login sem contexto e recomecava do zero. O
        // destino e validado no AuthContext (destinoSeguro) antes de ser
        // usado -- nao da pra confiar em query string sem checar.
        const volta = window.location.pathname + window.location.search
        window.location.href = `/entrar?redirect=${encodeURIComponent(volta)}`
      }
      error.userMessage = 'Sua sessão expirou. Entre de novo.'
    }

    // Login/cadastro recusado (conta suspensa, dado bloqueado) responde 403 com
    // o motivo: mostra na propria tela. Antes ia para /acesso-negado e o cliente
    // perdia a mensagem (07/10/2026).
    if (status === 403 && !isAuthEndpoint) {
      if (window.location.pathname !== '/acesso-negado') {
        window.location.href = '/acesso-negado'
      }
      error.userMessage = 'Acesso negado para este recurso.'
    }

    if (status === 404) {
      error.userMessage = 'Não encontrado.'
    }

    // O limitador responde em ingles ("ThrottlerException: Too Many Requests").
    if (status === 429) {
      error.userMessage = 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
    }

    if (status === 500) {
      error.userMessage = 'Erro no servidor. Tente de novo.'
    }

    if (!hasResponse) {
      error.userMessage = 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
    }

    return Promise.reject(error)
  },
)

// Products
export const productsAPI = {
  getAll: (
    search?: string,
    page?: number,
    limit?: number,
    category?: string,
    minPrice?: number,
    maxPrice?: number,
    classification01?: string,
    classification02?: string,
    classification03?: string,
    classification04?: string,
    tag?: string,
    options?: { sort?: string; onSale?: boolean; section?: string },
  ) =>
    api.get('/products', {
      params: {
        search,
        page,
        limit,
        category,
        minPrice,
        maxPrice,
        classification01,
        classification02,
        classification03,
        classification04,
        tag,
        sort: options?.sort || undefined,
        onSale: options?.onSale ? 1 : undefined,
        section: options?.section || undefined,
      },
    }),
  /** Secoes do departamento (Bovinos, Aves...) com a contagem -- chips do Mercado. */
  getSections: (category: string) => api.get<Array<{ name: string; count: number }>>('/products/sections', { params: { category } }),
  suggest: (q: string, limit = 6) => api.get('/products/suggest', { params: { q, limit } }),
  getPromotions: () => api.get('/products/promotions'),
  getMercadologicalTree: () => api.get('/products/mercadological-tree'),
  getOne: (id: string) => api.get(`/products/${id}`),
  getRecommendations: (id: string, limit = 6) => api.get(`/products/${id}/recommendations`, { params: { limit } }),
  create: (data: CreateProductPayload) => api.post('/products', data),
  update: (id: string, data: Partial<CreateProductPayload>) => api.put(`/products/${id}`, data),
  delete: (id: string) => api.delete(`/products/${id}`),
}

// Customers
export const customersAPI = {
  getAll: (search?: string) => api.get('/customers', { params: { search } }),
  getOne: (id: string) => api.get(`/customers/${id}`),
  create: (data: CreateCustomerPayload) => api.post('/customers', data),
  update: (id: string, data: Partial<CreateCustomerPayload>) => api.put(`/customers/${id}`, data),
  getFidelidade: (id: string) =>
    api.get<{ clubeFidelidade: boolean; nome?: string; categoria?: { descricao?: string } }>(`/customers/${id}/fidelidade`),
  // Exclusao de conta a pedido do titular (LGPD, 16/10/2026): anonimiza, nao apaga pedido/nota fiscal.
  remove: (id: string) => api.delete<{ id: string; deletedAt: string }>(`/customers/${id}`),
}

// Orders
export const ordersAPI = {
  getAll: (customerId?: string) => api.get('/orders', { params: customerId ? { customerId } : undefined }),
  getOne: (id: string) => api.get(`/orders/${id}`),
  create: (data: CreateOrderPayload) => api.post<CreatedOrderResponse>('/orders', data),
  updateStatus: (id: string, status: string) => api.put(`/orders/${id}/status`, { status }),
  getNfe: (id: string) =>
    api.get<{ disponivel: boolean; chaveAcesso?: string; numero?: number; serie?: number; xml?: string }>(`/orders/${id}/nfe`),
  /** O cliente aceita ou recusa as trocas sugeridas na separacao (08/10/2026). */
  decideSubstitutions: (orderId: string, decisions: Array<{ id: string; accept: boolean }>) =>
    api.post<{ accepted: number; rejected: number }>(`/orders/${orderId}/substitutions/decide`, { decisions }),
}

export const checkoutAPI = {
  createCart: (data: { customerId?: string; deviceId?: string }) => api.post<BackendCart>('/cart', data),
  addCartItem: (
    cartId: string,
    data: { productId: string; quantity: number; notes?: string; allowSubstitution?: boolean },
  ) => api.post<BackendCart>(`/cart/${cartId}/items`, data),
  createSession: (data: { cartId: string; idempotencyKey: string; customerId?: string }) =>
    api.post<{ session: CheckoutQuoteResponse['session']; reused: boolean }>('/checkout/sessions', data),
  quoteSession: (
    id: string,
    data: { customerId?: string; couponCode?: string; deliveryAddressId?: string; delivery?: CheckoutDeliveryPayload; scheduledFor?: string; ageConfirmed?: boolean },
  ) => api.post<CheckoutQuoteResponse>(`/checkout/sessions/${id}/quote`, data),
  confirmSession: (
    id: string,
    data: {
      customerId: string
      couponCode?: string
      deliveryAddressId?: string
      delivery?: CheckoutDeliveryPayload
      paymentMethod?: string
      notes?: string
      changeAmount?: string
      deviceId?: string
      scheduledFor?: string
      ageConfirmed?: boolean
      // Contexto do pixel para o Purchase pelo servidor (API de Conversoes da Meta).
      fbp?: string
      fbc?: string
      eventSourceUrl?: string
    },
  ) => api.post<CheckoutConfirmResponse>(`/checkout/sessions/${id}/confirm`, data),
  cancelSession: (id: string, reason?: string) => api.post(`/checkout/sessions/${id}/cancel`, { reason }),
}

function storedCustomerId(): string | undefined {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null')?.id || undefined
  } catch {
    return undefined
  }
}

export const couponsAPI = {
  validate: (code: string, subtotal: number) =>
    // Vai o cliente logado: sem ele o carrinho aceitava cupom que a pessoa já
    // usou, e a recusa só vinha no fechamento (24/12/2026).
    api.post<CouponValidationResult>('/coupons/validate', { code, subtotal, customerId: storedCustomerId() }),
  /** Contador de escassez ("restam X de Y") pra cupom com maxUses -- publico. */
  availability: (code: string) =>
    api.get<{ valid: boolean; remaining: number | null; maxUses: number | null }>(`/coupons/${encodeURIComponent(code)}/availability`),
}

// Auth
export type GoogleLoginPayload = { credential: string; name?: string; cpf?: string; whatsapp?: string; password?: string }
export type GoogleLoginResult =
  | { status: 'OK'; access_token: string; user: { id: string; name: string; email?: string; cpf?: string; whatsapp?: string } }
  | { status: 'NEEDS_PROFILE'; name: string; email: string | null }
  | { status: 'PASSWORD_REQUIRED' }

export type LoginCodeResult = { status: 'SENT'; email: string } | { status: 'NOT_FOUND' | 'NO_EMAIL' | 'EMAIL_DOWN' }
type SessionUser = { id: string; name: string; email?: string; cpf?: string; whatsapp?: string }
/** `passwordToken`: uso unico, para criar a senha nova logo depois de entrar. */
export type LoginCodeSession = { access_token: string; user: SessionUser; passwordToken: string }

export const authAPI = {
  google: (data: GoogleLoginPayload) => api.post<GoogleLoginResult>('/auth/customer/google', data),
  login: (identifier: string, password: string) => api.post('/auth/customer/login', { identifier, password }),
  register: (data: RegisterPayload) => api.post('/auth/customer/register', data),
  guestCheckout: (data: GuestCheckoutPayload) => api.post('/auth/customer/guest-checkout', data),
  requestLoginCode: (identifier: string) => api.post<LoginCodeResult>('/auth/customer/login-code', { identifier }),
  verifyLoginCode: (identifier: string, code: string) => api.post<LoginCodeSession>('/auth/customer/login-code/verify', { identifier, code }),
  /** Checkout convidado: os dados digitados ja sao de uma conta com senha? (08/10/2026) */
  accountCheck: (data: { whatsapp?: string; cpf?: string; email?: string }) =>
    api.post<{ exists: boolean; via?: 'whatsapp' | 'cpf' | 'email' }>('/auth/customer/account-check', data),
  resetPassword: (token: string, newPassword: string) =>
    api.post<{ message: string; access_token?: string; user?: SessionUser }>('/auth/customer/reset-password', { token, newPassword }),
  /** Cliente ja autenticado define a propria senha (conta de convidado nasce sem). */
  setPassword: (newPassword: string, currentPassword?: string) =>
    api.post('/auth/customer/set-password', { newPassword, ...(currentPassword ? { currentPassword } : {}) }),
  /** Cliente muda nome, e-mail e WhatsApp da propria conta; volta token novo. */
  updateProfile: (data: { name?: string; email?: string; whatsapp?: string }) => api.patch('/auth/customer/profile', data),
}

// Addresses
export const addressesAPI = {
  searchCEP: (cep: string) => api.get(`/addresses/search/${cep}`),
  list: (customerId: string) => api.get(`/addresses/${customerId}`),
  create: (customerId: string, data: CreateAddressPayload) => api.post(`/addresses/${customerId}`, data),
  update: (customerId: string, addressId: string, data: Partial<CreateAddressPayload>) =>
    api.put(`/addresses/${customerId}/${addressId}`, data),
  delete: (customerId: string, addressId: string) => api.delete(`/addresses/${customerId}/${addressId}`),
  setDefault: (customerId: string, addressId: string) => api.patch(`/addresses/${customerId}/${addressId}/default`),
}

// Delivery
export interface DeliveryLocalityOption {
  code: string
  name: string
  fee: number
  minutes?: number | null
  km?: number | null
  reference?: string | null
}

export const deliveryAPI = {
  calculate: (cep?: string, lat?: number, lng?: number, subtotal?: number, locality?: string, deliveryPointCode?: string) =>
    api.get<{
      fee: number | null
      freeAbove: number | null
      zoneName: string | null
      zoneId: string | null
      isFree: boolean
      outOfArea?: boolean
      requiresLocalitySelection?: boolean
      availableLocalities?: DeliveryLocalityOption[]
      selectedLocality?: string | null
      selectedLocalityCode?: string | null
    }>(
      '/delivery/calculate',
      {
        params: {
          ...(cep ? { cep } : {}),
          ...(lat != null ? { lat } : {}),
          ...(lng != null ? { lng } : {}),
          ...(subtotal != null ? { subtotal } : {}),
          ...(locality ? { locality } : {}),
          ...(deliveryPointCode ? { deliveryPointCode } : {}),
        },
      },
    ),
  // Base local do IBGE (CNEFE 2022, 158 mil enderecos de Petropolis com GPS
  // porta a porta) -- geocodificacao reversa instantanea e gratuita, cobre
  // servidoes/estradas vicinais que o CEP dos Correios agrupa num so CEP.
  ibgeReverse: (latitude: number, longitude: number) =>
    api.post<{
      logradouro: string
      numero: string | null
      bairro: string
      cep: string
      latitude: number
      longitude: number
      distanceMeters: number
    } | null>('/delivery/ibge/reverse', { latitude, longitude }),
}

// CMS
export const cmsAPI = {
  heroSlides: {
    getAll: () => api.get('/cms/hero-slides'),
  },
  storeBanners: {
    getAll: () => api.get('/cms/store-banners'),
    registerClick: (id: string) => api.post(`/cms/store-banners/${id}/click`),
    registerImpression: (id: string) => api.post(`/cms/store-banners/${id}/impression`),
  },
  categories: {
    getAll: () => api.get('/cms/categories'),
    getCommercial: () => api.get('/cms/categories/commercial'),
    getHomeVitrines: () => api.get('/cms/categories/home-vitrines'),
  },
  promoBanners: {
    getAll: () => api.get('/cms/promo-banners'),
  },
  sponsoredShelves: {
    getAll: () => api.get('/cms/sponsored-shelves'),
    registerImpression: (id: string) => api.post(`/cms/sponsored-shelves/${id}/impression`),
  },
}

// Encartes / campanhas promocionais do ERP Solidcom
export const promotionsAPI = {
  campaigns: {
    getActive: () => api.get('/promotions/campaigns/active'),
    getByErpId: (erpCampaignId: string | number) => api.get(`/promotions/campaigns/by-erp/${erpCampaignId}`),
  },
}

export const analyticsAPI = {
  getTopProducts: (limit = 8) => api.get('/analytics/top-products', { params: { limit } }),
}

export const recommendationsAPI = {
  getRebuy: (customerId: string, limit = 12) =>
    api.get('/recommendations/rebuy', { params: { customerId, limit } }),
  getShowcase: (segmentKey?: string, limit = 12) =>
    api.get('/recommendations/showcase', { params: { segmentKey, limit } }),
  getComplementary: (productId: string, limit = 12) =>
    api.get(`/recommendations/complementary/${productId}`, { params: { limit } }),
  getSubstitutes: (productId: string, limit = 8) =>
    api.get(`/recommendations/substitutes/${productId}`, { params: { limit } }),
}

export const recipesAPI = {
  list: (category?: string, page = 1, limit = 12, product?: string) =>
    api.get('/recipes', { params: { active: true, category, page, limit, ...(product ? { product } : {}) } }),
  getBySlug: (slug: string) => api.get(`/recipes/${slug}`),
  categories: () => api.get('/recipes/categories'),
}

export interface Notification {
  id: string
  type: 'ORDER_UPDATE' | 'PROMO' | 'CAMPAIGN'
  title: string
  body: string
  customerId?: string
  /** Destino do clique no sininho (o mesmo do push); nulo = so marca como lida. */
  url?: string | null
  read: boolean
  createdAt: string
}

/** Carrinho de quem esta logado no servidor (lembrete de carrinho esquecido, 02/10/2026). */
export const cartSnapshotAPI = {
  save: (items: Array<{ productId: string; quantity: number }>) => api.put('/cart-snapshot', { items }),
}

export const notificationsAPI = {
  list: () => api.get<Notification[]>('/notifications'),
  unreadCount: () => api.get<number>('/notifications/unread-count'),
  markAsRead: (id: string) => api.patch(`/notifications/${id}/read`),
  markAllAsRead: () => api.patch('/notifications/read-all'),
  clear: () => api.delete('/notifications'),
  subscribeToPush: (subscription: any) => api.post('/notifications/push-subscribe', subscription),
  // JON-148 (Auditoria 360): chamado no logout, pra este aparelho parar de
  // receber push da conta que acabou de saltar.
  unsubscribeFromPush: (endpoint: string) => api.delete('/notifications/push-subscribe', { data: { endpoint } }),
}

export const brandAPI = {
  get: () => api.get('/brand'),
}
