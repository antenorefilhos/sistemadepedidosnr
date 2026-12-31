import { winstonLogger } from '../../common/logger'
import { parseErpBusinessDateEnd } from '../../common/business-window'
import { Injectable, Logger } from '@nestjs/common'
import axios, { AxiosError, AxiosInstance } from 'axios'
import * as fs from 'fs'
import * as https from 'https'
import type { ERPProduct, ERPCampaign } from './solidcom-erp.service'

/**
 * Cliente da AntenorApi -- a API propria que le o SQL Server da loja
 * (DORSAL/Solidcon) direto e vai substituir a integracao com o Solidcom.
 *
 * Hoje cobre cancelamento, status no PDV e itens faturados -- as tres coisas
 * que a API do Solidcom nunca entregou. O sync de catalogo continua pelo
 * Solidcom ate a virada (ver JON-17).
 */

/** O pedido ja foi faturado no PDV -- cancelar geraria furo fiscal. */
export class OrderAlreadyInvoicedError extends Error {
  constructor(
    readonly cdEcomPedido: string,
    readonly detail?: unknown,
  ) {
    super(`Pedido ${cdEcomPedido} ja foi faturado no PDV e nao pode ser cancelado no ERP.`)
    this.name = 'OrderAlreadyInvoicedError'
  }
}

/** O pedido nunca chegou ao ERP -- nao ha o que cancelar la. */
export class OrderNotFoundInErpError extends Error {
  constructor(readonly cdEcomPedido: string) {
    super(`Pedido ${cdEcomPedido} nao existe no ERP.`)
    this.name = 'OrderNotFoundInErpError'
  }
}

/** Item de vitrine cru, como a AntenorApi devolve (id/sku = cdProduto do ERP). */
export type VitrineProdutoAntenorApi = {
  id: number
  sku: string
  syncOption: 'SEMPRE' | 'ESTOQUE'
}

export type VitrineCarrosselAntenorApi = {
  id: string
  titulo: string
  subtitulo: string
  // JON-198 (21/09/2026): "Ver tudo" de cada carrossel filtrava sempre pro
  // catalogo inteiro -- esses 2 campos dizem QUAL filtro real aplicar
  // (ver ProductsService.findAll, parametro `tag`). So `tipoFiltro==='tag'`
  // e suportado por enquanto; outros valores caem no link generico.
  tipoFiltro?: string
  valorFiltro?: string
  produtos: VitrineProdutoAntenorApi[]
}

export type VitrineEcommerceAntenorApi = {
  contexto: { perfil: string; momento: string; mes: number }
  personalidadeAtiva: {
    titulo: string
    subtitulo: string
    bannerPrincipal: { headline: string; subheadline: string; ctaTexto: string; tagFoco: string }
  }
  carrosseis: VitrineCarrosselAntenorApi[]
}

export type AntenorApiOrderStatus = {
  cdPedido: string
  cdFilial: number
  numeroDAV: string
  cdEcomPedido: string
  cliente?: string
  valorPedido?: number
  statusGeral: 'AGUARDANDO_PDV' | 'FATURADO_NO_PDV' | 'CANCELADO_NA_RETAGUARDA' | string
  faturamento?: {
    faturadoEm: string
    caixaPDV?: number
    numeroCupom?: number
    coo?: number
    chaveNFCe?: string
    valorCupom?: number
    valorTroco?: number
    /** Como o caixa registrou o recebimento (pode diferir do que o cliente escolheu no site). */
    meiosDePagamento?: Array<{ codigoModalidade?: number; descricaoModalidade?: string; valor?: number; troco?: number }>
  }
  cancelamento?: {
    canceladoEm: string
    motivo?: string
  }
}

export type FidelidadeMercafacil = {
  idCliente?: string
  cpf?: string
  nome?: string
  clubeFidelidade: boolean
  categoria?: { id?: number; descricao?: string }
  ativo?: boolean
}

export type NfeAntenorApi = {
  chaveAcesso: string
  numero?: number
  serie?: number
  protocolo?: string
  xml?: string
}

/** Formato bruto de `GET /api/integracao/encartes` (AEF-032/JON-107, v1.10.0). */
type EncartesAntenorApiResponse = {
  encartes: Array<{
    erpCampaignId: number
    name: string
    startDate: string
    endDate: string
    itens: Array<{
      ean: string
      precoNormal: number
      precoPromocional: number
      // JON-184/JON-183 (AEF-034/v1.11.0): campos enriquecidos.
      destaqueCapa?: boolean
      sugestaoForte?: boolean
      atacado?: { quantidadeMinima?: number; precoAtacado?: number }
      precoClubeDesconto?: number
    }>
  }>
}

export type CreateAntenorApiOrderPayload = {
  cdEcomPedido: string
  valorTotal: number
  valorFrete: number
  formaPagamentoTexto: string
  observacao: string
  aceitaTroca: boolean
  // v1.9.0 (AEF-031/JON-106, 12/09/2026): ate aqui esses dois campos existiam
  // no conector Solidcom (desligado) e nunca foram carregados pro
  // AntenorApi -- regressao da migracao. "Hora Combinada" ficava sempre
  // vazia no PDV. retiraNaLoja tem fallback pelo endereco ausente do lado
  // deles, mas mandar explicito evita depender de inferencia.
  hrCombinada?: string
  retiraNaLoja?: boolean
  cliente: {
    documento: string
    nome: string
    telefone: string
    email?: string | null
    // A API rejeita `null` (Fastify JSON Schema: "must be object") -- pra
    // retirada na loja a CHAVE precisa ser omitida (undefined), verificado
    // ao vivo em 10/09/2026.
    endereco?: {
      logradouro: string
      numero: string
      complemento?: string
      bairro: string
      cidade: string
      cep: string
    }
  }
  itens: Array<{
    cdProduto: number
    cdEAN?: string
    quantidade: number
    precoUnitario: number
    precoTabelaNormal?: number
  }>
}

export type AntenorApiOrderCreatedResult = {
  sucesso: boolean
  cdPedido: string
  numeroDAV: string
  cdEcomPedido: string
  valorTotal: number
  instrucaoPDV?: string
  idempotente: boolean
}

export type ItemFaturadoAntenorApi = {
  nrItem?: number
  cdProduto?: number | null
  ean?: string | null
  descricao?: string | null
  qtdPedida?: number | null
  qtdFaturada: number
  vlUnitario: number
  vlTotal?: number | null
  vlDesconto?: number | null
  canceladoNoCaixa?: boolean | null
}

@Injectable()
export class AntenorApiService {
  private readonly logger = new Logger(AntenorApiService.name)

  /**
   * Resolvido sob demanda, nao no construtor.
   *
   * `requireEnv` num campo de classe estoura no boot -- correto pro Solidcom,
   * que sempre esteve ligado, e errado aqui: este modulo nasce desligado e a
   * VPS ainda nao tem rota ate a loja (JON-11). Derrubar a API inteira por uma
   * variavel de um conector desligado seria trocar um problema por outro maior.
   *
   * Mas tambem nao existe default: sem a variavel, a chamada falha dizendo
   * exatamente o que falta. O que nao pode acontecer -- e ja aconteceu nesta
   * base -- e apontar pro lugar errado em silencio.
   */
  private get baseUrl(): string {
    const url = process.env.ANTENOR_API_URL
    if (!url) {
      throw new Error(
        'ANTENOR_API_URL nao esta definida. O conector AntenorApi esta ligado mas nao sabe pra onde falar.',
      )
    }
    return url.replace(/\/+$/, '')
  }

  private get loja(): number {
    return Number(process.env.ANTENOR_API_LOJA || 1)
  }

  private get timeoutMs(): number {
    return Number(process.env.ANTENOR_API_TIMEOUT_MS || 30000)
  }

  /**
   * Teto da requisicao INTEIRA (conexao + resposta + corpo). O `timeout` do axios
   * e de inatividade do socket: nao limita o tempo total.
   */
  private get prazoTotalMs(): number {
    return Number(process.env.ANTENOR_API_DEADLINE_MS || 120000)
  }

  private clienteCache: AxiosInstance | null = null

  // --- Protecao contra a API fora do ar (17/11/2026) ---------------------------
  // De 15/11 15:05 a 16/11 13:56 a AntenorApi ficou inalcancavel. O sync completo
  // das 16:00 ficou preso ate ela voltar (o timeout do axios e de inatividade, nao
  // de tempo total) e segurou a trava de todos os syncs seguintes: 23 h sem
  // atualizar o catalogo. Em paralelo, cada pagina de produto esperava 30 s pela
  // cesta, e foram 221 vezes. Duas defesas, as duas aqui no cliente:
  //  1) toda requisicao ganha um prazo TOTAL (AbortSignal);
  //  2) depois de 3 falhas de rede seguidas, as LEITURAS (GET) falham na hora por
  //     60 s em vez de cada uma esperar o proprio timeout. Escrita (pedido,
  //     cancelamento) nunca e barrada: o reenvio automatico cuida e qualquer
  //     resposta da API fecha o circuito.
  private falhasDeRedeSeguidas = 0
  private circuitoAbertoAte = 0
  private static readonly FALHAS_PARA_ABRIR = 3
  private static readonly PAUSA_CIRCUITO_MS = 60_000

  /**
   * Cliente HTTP configurado: chave no header e certificado fixado.
   *
   * A API da loja e publicada em `https://45.239.193.56:5001` com certificado
   * AUTOASSINADO, de proposito. Ela tem um consumidor so -- este backend --,
   * entao confiar num certificado especifico e mais forte que confiar em
   * qualquer CA publica: um intermediario precisaria da chave privada deles,
   * nao bastaria uma CA comprometida.
   *
   * Isso significa que `ANTENOR_API_CA_PATH` e obrigatorio quando a URL e
   * `https`. Sem ele so haveria duas saidas, e as duas sao ruins: falhar todo
   * request, ou desligar a validacao com `rejectUnauthorized: false` -- que e
   * pior que HTTP puro, porque parece seguro e aceita qualquer certificado.
   */
  private get cliente(): AxiosInstance {
    if (this.clienteCache) return this.clienteCache

    const base = this.baseUrl
    const chave = process.env.ANTENOR_API_KEY
    if (!chave) {
      throw new Error(
        'ANTENOR_API_KEY nao esta definida. O conector AntenorApi esta ligado mas nao tem credencial.',
      )
    }

    let httpsAgent: https.Agent | undefined
    if (base.startsWith('https://')) {
      const caminhoCa = process.env.ANTENOR_API_CA_PATH
      if (!caminhoCa) {
        throw new Error(
          'ANTENOR_API_CA_PATH nao esta definida. A AntenorApi usa certificado autoassinado; ' +
            'sem o certificado publico nao ha como validar a conexao.',
        )
      }
      httpsAgent = new https.Agent({
        ca: fs.readFileSync(caminhoCa),
        rejectUnauthorized: true,
        keepAlive: true,
      })
    }

    const novo = axios.create({
      baseURL: base,
      timeout: this.timeoutMs,
      httpsAgent,
      headers: { Authorization: `Bearer ${chave}` },
    })
    this.protegerCliente(novo)
    this.clienteCache = novo
    return novo
  }

  private protegerCliente(cliente: AxiosInstance): void {
    cliente.interceptors.request.use((config) => {
      const restanteMs = this.circuitoAbertoAte - Date.now()
      if (restanteMs > 0 && String(config.method).toLowerCase() === 'get') {
        throw new AxiosError(
          `AntenorApi indisponivel: circuito aberto por mais ${Math.ceil(restanteMs / 1000)}s`,
          'ECIRCUITOABERTO',
          config,
        )
      }
      if (!config.signal) config.signal = AbortSignal.timeout(this.prazoTotalMs)
      return config
    })

    cliente.interceptors.response.use(
      (resposta) => {
        this.registrarContato()
        return resposta
      },
      (erro: unknown) => {
        if (axios.isAxiosError(erro)) {
          if (erro.response) this.registrarContato()
          else if (erro.code !== 'ECIRCUITOABERTO') this.registrarFalhaDeRede()

          if (axios.isCancel(erro) && erro.config?.signal?.aborted) {
            erro.message = `prazo total estourado (${String(erro.config.method).toUpperCase()} ${erro.config.url})`
            erro.code = 'EPRAZOTOTAL'
          }
          this.esconderChave(erro)
        }
        return Promise.reject(erro)
      },
    )
  }

  /** Qualquer resposta HTTP (ate 4xx/5xx) prova que a API esta de pe: fecha o circuito. */
  private registrarContato(): void {
    if (this.falhasDeRedeSeguidas >= AntenorApiService.FALHAS_PARA_ABRIR) {
      this.logger.log('antenor_api_circuito_fechado: a AntenorApi voltou a responder')
    }
    this.falhasDeRedeSeguidas = 0
    this.circuitoAbertoAte = 0
  }

  private registrarFalhaDeRede(): void {
    this.falhasDeRedeSeguidas += 1
    if (this.falhasDeRedeSeguidas >= AntenorApiService.FALHAS_PARA_ABRIR) {
      const jaAberto = this.circuitoAbertoAte > Date.now()
      this.circuitoAbertoAte = Date.now() + AntenorApiService.PAUSA_CIRCUITO_MS
      if (!jaAberto) {
        this.logger.warn(
          `antenor_api_circuito_aberto: ${this.falhasDeRedeSeguidas} falhas de rede seguidas, ` +
            `leituras falham na hora por ${AntenorApiService.PAUSA_CIRCUITO_MS / 1000}s`,
        )
      }
    }
  }

  /**
   * O erro carrega `config.headers.Authorization` (a chave) e quem o serializa
   * (log, `lastError`, auditoria) vazaria. So afeta a copia da requisicao que
   * falhou, nao o cabecalho padrao do cliente.
   */
  private esconderChave(erro: AxiosError): void {
    const headers = erro.config?.headers as unknown as
      | { set?: (nome: string, valor: string) => void; Authorization?: string }
      | undefined
    if (!headers) return
    if (typeof headers.set === 'function') headers.set('Authorization', '[redigido]')
    else if (headers.Authorization) headers.Authorization = '[redigido]'
  }

  /**
   * Cancela o pedido no ERP pelo NOSSO numero (`orders.numero` = `cdEcomPedido`).
   *
   * Usa a rota com body de proposito, nao a rota com o identificador na URL.
   * A rota com parametro e polimorfica -- aceita `cdPedido`, DAV ou
   * `cdEcomPedido` e deduz qual e. Os tres espacos de numeracao podem se
   * sobrepor (o nosso numero sai de hash, nao e sequencial), e uma colisao ali
   * cancelaria o pedido errado devolvendo 200. O body diz qual chave e.
   */
  async cancelOrder(cdEcomPedido: string | number, motivo?: string): Promise<void> {
    const numero = String(cdEcomPedido)

    try {
      await this.cliente.post('/api/integracao/pedidos/cancelar', {
        cdEcomPedido: numero,
        motivo: motivo || 'Cancelado no e-commerce',
        loja: this.loja,
      })
      this.logger.log(`Pedido ${numero} cancelado no ERP via AntenorApi`)
    } catch (error) {
      const status = (error as AxiosError)?.response?.status

      // 409 e 404 sao respostas de negocio, nao falhas de comunicacao: repetir
      // nao muda o resultado. Viram erro tipado pra quem chamou decidir, em vez
      // de entrar na fila de retentativa e bater na mesma parede pra sempre.
      if (status === 409) {
        throw new OrderAlreadyInvoicedError(numero, (error as AxiosError)?.response?.data)
      }
      if (status === 404) {
        throw new OrderNotFoundInErpError(numero)
      }

      throw error
    }
  }

  /**
   * Sincroniza pesos ajustados e cortes da separacao de volta pro ERP (JON-29).
   *
   * Ate 08/09/2026 o app de separacao gravava o peso real e o corte so no
   * nosso banco: o Solidcom nunca ficava sabendo, e o operador do caixa
   * precisava reconferir/corrigir tudo na mao ao importar o DAV -- anulando
   * boa parte do ganho de ter separacao pelo celular.
   *
   * Chamado no fim da separacao (`sendToCashier`), antes do pedido ir pro
   * caixa. Quem chama e o PickedItemsSyncService, que repete ate chegar.
   * `already_invoiced`: o cupom saiu antes, nao ha mais o que atualizar.
   */
  async updatePickedItems(
    identificador: string | number,
    itens: Array<{
      erpProductId: number
      quantidade: number
      cancelado?: boolean
      motivoCorte?: string
      /** So nos itens incluidos na separacao. */
      precoUnitario?: number
      ean?: string
    }>,
    separador?: { codigo: number; nome: string },
  ): Promise<'updated' | 'already_invoiced'> {
    try {
      const { data } = await this.cliente.put<{ separadorGravado?: boolean; separadorMotivo?: string } | undefined>(
        `/api/integracao/pedidos/${encodeURIComponent(String(identificador))}/itens`,
        {
          loja: this.loja,
          itens: itens.map((item) => ({
            cdProduto: item.erpProductId,
            quantidade: item.cancelado ? 0 : item.quantidade,
            cancelado: Boolean(item.cancelado),
            ...(item.motivoCorte ? { motivoCorte: item.motivoCorte } : {}),
            ...(item.precoUnitario && item.ean ? { precoUnitario: item.precoUnitario, cdEAN: item.ean } : {}),
          })),
          // Vai no campo Vendedor do pedido (JON-290). Codigo recusado nao impede os itens.
          ...(separador ? { separador } : {}),
        },
      )
      if (separador && data?.separadorGravado !== true) {
        winstonLogger.warn('separador_nao_gravado_erp', { pedido: identificador, codigo: separador.codigo, motivo: data?.separadorMotivo ?? 'SEM_RESPOSTA' })
      }
      this.logger.log(`Itens do pedido ${identificador} sincronizados no ERP apos separacao`)
      return 'updated'
    } catch (error) {
      const status = (error as AxiosError)?.response?.status

      // Pedido ja faturado: o operador foi mais rapido que a sincronizacao, ou
      // o cutover ja fechou o caixa antes. Nao e falha -- so nao ha mais o que
      // atualizar na retaguarda.
      if (status === 409) {
        this.logger.warn(`Pedido ${identificador} ja faturado no PDV -- sync de itens ignorado.`)
        return 'already_invoiced'
      }
      if (status === 404) {
        throw new OrderNotFoundInErpError(String(identificador))
      }

      throw error
    }
  }

  /**
   * Cria o vendedor no ERP, ou devolve o que ja existe com esse nome
   * (`criado: false`; a comparacao ignora maiuscula e acento). JON-290.
   */
  async ensureSeller(nome: string): Promise<{ codigo: number; nome: string; criado: boolean; ativo: boolean }> {
    const { data } = await this.cliente.post<{ codigo: number; nome: string; criado: boolean; ativo: boolean }>('/api/integracao/vendedores', { nome })
    return data
  }

  /** Percentual de comissao no cadastro do vendedor (0,5% = 0.5). */
  async setSellerCommission(codigo: number, percentual: number): Promise<void> {
    await this.cliente.put(`/api/integracao/vendedores/${codigo}/comissao`, { percentual })
  }

  /** Consulta o estado do pedido no PDV. Aceita o nosso numero, o DAV ou o cdPedido. */
  async getOrderStatus(identificador: string | number): Promise<AntenorApiOrderStatus | null> {
    try {
      const { data } = await this.cliente.get<AntenorApiOrderStatus>(
        `/api/integracao/pedidos/${encodeURIComponent(String(identificador))}/status-pdv`,
      )
      return data
    } catch (error) {
      if ((error as AxiosError)?.response?.status === 404) return null
      throw error
    }
  }

  /**
   * Itens que o PDV realmente faturou, para reconciliar contra o pedido.
   *
   * `null` quando o pedido ainda nao passou no caixa -- nao e erro, e o estado
   * normal de todo pedido antes do faturamento.
   */
  async getInvoicedItems(identificador: string | number): Promise<ItemFaturadoAntenorApi[] | null> {
    try {
      const { data } = await this.cliente.get<{ itens?: ItemFaturadoAntenorApi[] }>(
        `/api/integracao/pedidos/${encodeURIComponent(String(identificador))}/itens-faturados`,
      )
      return data?.itens ?? null
    } catch (error) {
      if ((error as AxiosError)?.response?.status === 404) return null
      throw error
    }
  }

  /**
   * Status de fidelidade do cliente no CRM Mercafacil, via CPF (JON-34,
   * v1.8.0). `null` quando o CPF nao e cliente cadastrado -- nao e erro, a
   * maioria dos CPFs do storefront nunca fez cadastro fisico na loja.
   */
  async getFidelidade(cpf: string): Promise<FidelidadeMercafacil | null> {
    const cpfLimpo = String(cpf || '').replace(/\D/g, '')
    if (!cpfLimpo) return null

    try {
      const { data } = await this.cliente.get<{ sucesso?: boolean; cliente?: FidelidadeMercafacil }>(
        `/api/integracao/clientes/${encodeURIComponent(cpfLimpo)}/fidelidade`,
      )
      return data?.cliente ?? null
    } catch (error) {
      if ((error as AxiosError)?.response?.status === 404) return null
      throw error
    }
  }

  /**
   * XML da NFC-e do pedido faturado (JON-34, v1.8.0). `null` cobre dois casos
   * distintos que o chamador nao precisa diferenciar pra decidir o que
   * mostrar ("ainda nao tem nota"): pedido nao faturado, OU faturado mas o
   * XML ainda nao chegou do transmissor fiscal -- confirmado em campo
   * (10/09/2026, DAV 102074 faturado sem XML sincronizado ainda).
   */
  async getNfe(identificador: string | number): Promise<NfeAntenorApi | null> {
    try {
      const { data } = await this.cliente.get<NfeAntenorApi>(
        `/api/integracao/pedidos/${encodeURIComponent(String(identificador))}/nfe`,
      )
      return data
    } catch (error) {
      if ((error as AxiosError)?.response?.status === 404) return null
      throw error
    }
  }

  /**
   * Encartes/campanhas ativos do ERP com itens aninhados (AEF-032/JON-107,
   * v1.10.0) -- traduz o formato deles (`itens[].precoNormal/precoPromocional`)
   * pro nosso `ERPCampaign` interno (`items[].regularPrice/promotionalPrice`).
   * Usado por `PromotionsService.syncFromERP()` pra ligar a vigencia do
   * banner ao encarte real, sem depender mais do stub do Solidcom.
   */
  async getEncartesAtivos(): Promise<ERPCampaign[]> {
    const { data } = await this.cliente.get<EncartesAntenorApiResponse>('/api/integracao/encartes', {
      params: { loja: this.loja, ativasApenas: true, comItens: true },
    })
    return (data?.encartes ?? []).map((encarte) => ({
      erpCampaignId: encarte.erpCampaignId,
      name: encarte.name,
      startDate: encarte.startDate,
      endDate: encarte.endDate,
      items: (encarte.itens ?? []).map((item) => ({
        ean: item.ean,
        regularPrice: item.precoNormal,
        promotionalPrice: item.precoPromocional,
        highlightCover: item.destaqueCapa,
        strongSuggestion: item.sugestaoForte,
        wholesaleMinQty: item.atacado?.quantidadeMinima,
        wholesalePrice: item.atacado?.precoAtacado,
        clubPrice: item.precoClubeDesconto,
      })),
    }))
  }

  /**
   * Cria o pedido na retaguarda, gerando o DAV pra importar no PDV (JON-17,
   * cutover Solidcom -> AntenorApi).
   *
   * Idempotente por `cdEcomPedido` do lado deles: reenviar o mesmo pedido
   * (retry de rede, reenvio automatico) nao duplica o DAV, devolve o mesmo
   * numero com `idempotente: true`. Espelha o `numero` que ja usamos pro
   * Solidcom (`toExternalOrderNumber`) -- mesmo identificador nos dois
   * conectores, o que mantem cancelamento/webhook funcionando sem trocar de
   * chave no meio da migracao.
   */
  /**
   * Saude do ERP pelo cliente com o certificado fixado (01/10/2026). O
   * /health/detail e a tela Integracoes chamavam com axios puro, que recusa o
   * certificado proprio deles (DEPTH_ZERO_SELF_SIGNED_CERT) -- e marcavam o
   * ERP "fora do ar" com ele funcionando.
   */
  async ping(): Promise<{ status: 'ok' | 'degraded' | 'down'; latencyMs: number; detail: string | null }> {
    const start = Date.now()
    try {
      await this.cliente.get('/health', { timeout: 5000 })
      return { status: 'ok', latencyMs: Date.now() - start, detail: null }
    } catch (err) {
      const latencyMs = Date.now() - start
      if (axios.isAxiosError(err) && err.response) return { status: 'degraded', latencyMs, detail: `HTTP ${err.response.status}` }
      return { status: 'down', latencyMs, detail: axios.isAxiosError(err) ? err.code || 'sem resposta' : 'sem resposta' }
    }
  }

  async createOrder(payload: CreateAntenorApiOrderPayload): Promise<AntenorApiOrderCreatedResult> {
    const { data } = await this.cliente.post<AntenorApiOrderCreatedResult>('/api/integracao/pedidos', {
      filialId: this.loja,
      ...payload,
    })
    return data
  }

  /**
   * Catalogo completo (JON-17). `limite=20000` cobre o catalogo inteiro
   * (~15.9 mil produtos) numa chamada so -- medido em ~12,5s pelo `[A1-API]`,
   * mais rapido que o GetProdutos do Solidcom.
   */
  async syncProducts(): Promise<{ synced: number; failed: number; data: ERPProduct[] }> {
    try {
      const { data } = await this.cliente.get('/api/integracao/produtos', {
        params: { limite: 20000, pagina: 1, loja: this.loja },
        // Medido em 3-58 s. Sem `timeout` proprio valia o padrao de 30 s do cliente,
        // e a carga das 11h de 24/12/2026 (49 s do lado deles) foi abortada.
        timeout: Math.max(this.timeoutMs, 180_000),
        signal: AbortSignal.timeout(Math.max(this.prazoTotalMs, 180_000)),
      })
      const items = this.extractProducts(data)
      return { synced: items.length, failed: 0, data: items }
    } catch (error) {
      this.logger.error('Erro na sincronizacao de catalogo via AntenorApi:', error)
      throw new Error('Falha ao sincronizar catalogo com a AntenorApi')
    }
  }

  /**
   * Vitrines Inteligentes (JON-172/173, AEF-036/037): personalidade contextual
   * por dia da semana/perfil, com deduplicacao cross-carrossel ja resolvida no
   * lado deles. So os campos que o nosso mapeamento usa (`id`/`sku`/`syncOption`)
   * sao tipados aqui de proposito -- o resto (preco, foto, estoque) e ignorado
   * porque a vitrine que o cliente ve usa SEMPRE o nosso catalogo (preco/foto/
   * estoque locais), nunca o retorno deles: eles decidem "quais produtos e em
   * que ordem", nao "quanto custa" ou "qual foto mostrar".
   */
  async getVitrines(params: {
    filialId?: number
    perfil?: 'condominio' | 'bairro'
    momento?: 'semana' | 'fim_de_semana'
    mes?: number
    limitePorCarrossel?: number
  }): Promise<VitrineEcommerceAntenorApi> {
    // ~23-29 s em 08/10/2026, encostando nos 30 s padrao. Roda por tras do
    // cache da Home (HomeVitrinesService), entao pode esperar mais.
    const { data } = await this.cliente.get<VitrineEcommerceAntenorApi>('/api/integracao/vitrines', {
      params: { loja: this.loja, ...params },
      timeout: Math.max(this.timeoutMs, 60_000),
    })
    return data
  }

  /**
   * Compre-junto da cesta real do PDV (ORD-021): pares observados nos cupons,
   * recalculado toda noite na AntenorApi. So devolve cdProduto + pontuacao;
   * custo/margem ja vem embutidos na pontuacao e nunca saem da API.
   */
  async getCesta(cdProduto: number, limite = 12): Promise<{ versao: number; geradoEm?: string; itens: Array<{ cdProduto: number; origem: 'produto' | 'categoria'; pontuacao: number }> }> {
    // Roda dentro da pagina do produto: com a API fora do ar o cliente esperava 30 s
    // (221 vezes entre 15 e 16/11). Aqui desiste em 6 s e a vitrine segue sem a cesta.
    const { data } = await this.cliente.get(`/api/ecommerce/cesta/${cdProduto}`, {
      params: { limite },
      timeout: 6000,
      signal: AbortSignal.timeout(8000),
    })
    return data
  }

  /**
   * JON-204/205 (22/09/2026): Motor de Presenca Real & Mostruario Inteligente
   * (v1.18.0, AEF-048) -- endpoints de governanca pro admin acompanhar/agir
   * sobre a classificacao dinamica de TipoIntegracao (SEMPRE/ESTOQUE/NUNCA
   * calculado por sinais vitais, nao mais so estoque cru do ERP).
   */
  async getMostruarioMetricas(filialId: number): Promise<unknown> {
    const { data } = await this.cliente.get('/api/ecommerce/mostruario/metricas', { params: { filialId } })
    return data
  }

  async getMostruarioQuarentena(filialId: number): Promise<unknown[]> {
    const { data } = await this.cliente.get('/api/ecommerce/mostruario/quarentena', { params: { filialId } })
    return Array.isArray(data) ? data : []
  }

  async getMostruarioProdutosSalvos(filialId: number): Promise<unknown[]> {
    const { data } = await this.cliente.get('/api/ecommerce/mostruario/produtos-salvos', { params: { filialId } })
    return Array.isArray(data) ? data : []
  }

  async desbloquearMostruario(params: { cdProduto: number; filialId: number; motivo: string; usuario: string }): Promise<unknown> {
    const { data } = await this.cliente.post('/api/ecommerce/mostruario/desbloquear', params)
    return data
  }

  /**
   * "Voltar ao site" (API v1.37.0, 02/12/2026): fixa de forma duravel um produto que o
   * mostruario tirou por giro lento (ex.: vinho pela ADEGA_GIRO_LENTO) e que a loja ainda
   * tem. Vale como ESTOQUE (so com saldo no ERP) ate `ate` (AAAA-MM-DD, inclusive; maximo
   * hoje + 90); depois volta a regra normal. Preco e saldo vem ao vivo do feed. A recusa
   * (inativo, regra de taxa/sacola, excluido do e-commerce) volta como 4xx com
   * `{ ok: false, codigo, mensagem }`; quem chama traduz com `motivoDaRecusa`.
   */
  async voltarAoSite(params: { cdProduto: number; usuario: string; ate: string; motivo: string }): Promise<{ ate: string; estoqueERP?: number; noSiteAgora?: boolean }> {
    const { data } = await this.cliente.post('/api/ecommerce/mostruario/voltar-ao-site', { ...params, loja: this.loja })
    return data
  }

  async desfazerVoltarAoSite(cdProduto: number): Promise<void> {
    await this.cliente.delete('/api/ecommerce/mostruario/voltar-ao-site', { data: { cdProduto, loja: this.loja } })
  }

  /** So os que valem hoje. `ate` e o ultimo dia; o produto volta a regra normal no dia seguinte. */
  async listarVoltarAoSite(): Promise<Array<{ cdProduto: number; ate: string; usuario?: string; motivo?: string; criadoEm?: string }>> {
    const { data } = await this.cliente.get('/api/ecommerce/mostruario/voltar-ao-site', { params: { loja: this.loja } })
    return Array.isArray(data?.produtos) ? data.produtos : []
  }

  async recalcularMostruario(filialId: number): Promise<unknown> {
    const { data } = await this.cliente.post('/api/ecommerce/mostruario/recalcular', null, { params: { filialId } })
    return data
  }

  /** Sync incremental -- so o que mudou desde `hours` atras (~500ms medido). */
  async fetchRecentChanges(hours: number): Promise<ERPProduct[]> {
    const since = new Date(Date.now() - hours * 3600000).toISOString().slice(0, 19)
    try {
      const { data } = await this.cliente.get('/api/integracao/produtos/alterados', {
        params: { desde: since, loja: this.loja },
      })
      return this.extractProducts(data)
    } catch (error) {
      const reason = axios.isAxiosError(error) ? error.message : 'erro desconhecido'
      this.logger.warn(`Falha ao buscar alteracoes recentes da AntenorApi (${reason})`)
      return []
    }
  }

  // JON-17: testado ao vivo em 10/09/2026 -- `GET /api/integracao/produtos`
  // devolve `{ total, pagina, produtos: [...] }`, nao array puro nem
  // `{ data: [...] }` como a doc dava a entender. `/produtos/alterados`
  // ainda nao foi confirmado ao vivo com o mesmo rigor -- aceita as mesmas
  // variantes por seguranca, mas precisa reteste antes de confiar 100%.
  private extractProducts(rawData: unknown): ERPProduct[] {
    const row = rawData as Record<string, unknown>
    const items = Array.isArray(rawData)
      ? rawData
      : Array.isArray(row?.produtos)
        ? row.produtos
        : Array.isArray(row?.data)
          ? row.data
          : Array.isArray(row?.items)
            ? row.items
            : []

    return (items as unknown[])
      .map((item) => this.normalizeProduct(item as Record<string, unknown>))
      .filter((item): item is ERPProduct => item !== null)
  }

  /**
   * Mapeia a resposta de `GET /api/integracao/produtos` (campos ja tipados e
   * confirmados com o `[A1-API]` em 10/09/2026, ver braincoletivo) pro mesmo
   * formato `ERPProduct` que o sync do Solidcom produz -- e o que deixa
   * `applyErpProducts` (products.service.ts) source-agnostico, sem precisar
   * mudar nada la.
   */
  private normalizeProduct(row: Record<string, unknown>): ERPProduct | null {
    const ean = String(row.CODIGO_EAN ?? '').trim()
    // Nome de exibicao = DescricaoEcommerce (padronizado na JON-129). Ate
    // 28/09/2026 usava PRODUTO, que no feed completo e igual mas no
    // /alterados vem cru do ERP ("CERVEJA PILSEN ANTARCTICA LATA 473ML 12un"):
    // o sync de hora em hora sobrescrevia os nomes bons do sync completo.
    const name = String(row.DescricaoEcommerce || row.PRODUTO || '').trim()
    const erpProductIdRaw = Number(row.ID_PRODUTO)
    const erpProductId = Number.isFinite(erpProductIdRaw) ? erpProductIdRaw : undefined

    // VL_PRODUTO_NORMAL -> price, VL_PRODUTO -> promotionalPrice (so quando
    // menor que o normal) -- mapeamento validado com query real no banco em
    // 10/09/2026 (Arroz R$32,59 sem promo; Abacate R$6,99 -> R$4,99 com
    // promo), nao so na palavra do outro agente.
    const normalPrice = Number(row.VL_PRODUTO_NORMAL)
    const currentPrice = Number(row.VL_PRODUTO)
    const price = Number.isFinite(normalPrice) ? normalPrice : currentPrice
    const promotionalPrice =
      Number.isFinite(currentPrice) && Number.isFinite(normalPrice) && currentPrice < normalPrice
        ? currentPrice
        : undefined
    // JON-187: vigencia da promocao (PROMOCAO_VALIDA_ATE/promocaoValidaAte,
    // confirmado com [A1-API] em 18/09) -- so faz sentido junto de uma
    // promotionalPrice de verdade, senao um valor de vigencia orfao sem
    // preco promocional nao tem o que expirar.
    const validUntilRaw = row.PROMOCAO_VALIDA_ATE ?? row.promocaoValidaAte
    const promotionalPriceValidUntil =
      promotionalPrice !== undefined && typeof validUntilRaw === 'string' && validUntilRaw
        ? parseErpBusinessDateEnd(validUntilRaw)
        : undefined

    if (!ean || !name || !Number.isFinite(price)) return null

    // 03/10/2026: vinho da adega veio no feed com preco 0 (sem preco de venda
    // na loja 1) e ficou a venda por R$ 0,00. Sem preco nao se vende.
    const active = row.Ativo !== false && row.excluidoEcommerce !== true && price > 0
    const stock = Number(row.QTD_PRODUTO) || 0
    const isFractional = row.Fracionado === true
    const fractionStep = Number(row.Fracionamento)
    const unit = typeof row.Emb === 'string' && row.Emb ? row.Emb : undefined
    const alternativeDescription = typeof row.txtFracionamento === 'string' && row.txtFracionamento
      ? `Fracionamento: ${row.txtFracionamento}`
      : undefined
    const classification01 = typeof row.Classificacao01 === 'string' ? row.Classificacao01 : undefined
    const classification02 = typeof row.Classificacao02 === 'string' ? row.Classificacao02 : undefined
    const classification03 = typeof row.Classificacao03 === 'string' ? row.Classificacao03 : undefined
    const classification04 = typeof row.Classificacao04 === 'string' ? row.Classificacao04 : undefined
    // TipoIntegracao ja vem no enum exato (SEMPRE/ESTOQUE/NUNCA), sem precisar
    // de resolveSyncOption feito pro texto solto do Solidcom.
    const syncOptionRaw = String(row.TipoIntegracao ?? '').toUpperCase()
    const syncOption = (['SEMPRE', 'ESTOQUE', 'NUNCA'] as const).includes(syncOptionRaw as never)
      ? (syncOptionRaw as 'SEMPRE' | 'ESTOQUE' | 'NUNCA')
      : undefined
    const category = this.resolveCategory(classification01 || '', classification02 || '')

    // JON-179/AEF-035 (18/09/2026): taxonomia canonica -- confirmada com
    // [A1-API] no braincoletivo (18/09, 02:15) que ja vem nos 3 endpoints de
    // sync que consumimos (full, incremental, EAN), nao so na listagem
    // paginada pensada pro frontend deles. Substitui o ProductCategoryMapping
    // quando presente (decisao do Jonathan) -- ver applyErpProducts.
    const ecommerceDepartment = typeof row.departamentoEcommerce === 'string' && row.departamentoEcommerce
      ? row.departamentoEcommerce
      : undefined
    const ecommerceCategory = typeof row.categoriaEcommerce === 'string' && row.categoriaEcommerce
      ? row.categoriaEcommerce
      : undefined
    const ecommerceTags = Array.isArray(row.tagsEcommerce)
      ? (row.tagsEcommerce as unknown[]).filter((tag): tag is string => typeof tag === 'string')
      : undefined
    // excluidoEcommerce isola os itens impropios pro consumidor final (uso
    // interno, materia-prima industrial, mortos) -- reaproveita `active`
    // acima, que ja e o unico sinal de "nao vendavel" checado por
    // isProductSellable(), em vez de inventar um segundo flag.

    const normalized: ERPProduct = {
      ean,
      erpProductId,
      name: name.substring(0, 100),
      active,
      price,
      stock,
      isFractional,
    }
    if (promotionalPrice !== undefined) normalized.promotionalPrice = promotionalPrice
    if (promotionalPriceValidUntil && !Number.isNaN(promotionalPriceValidUntil.getTime())) {
      normalized.promotionalPriceValidUntil = promotionalPriceValidUntil
    }
    if (Number.isFinite(fractionStep) && fractionStep > 0) normalized.fractionStep = fractionStep
    if (unit) normalized.unit = unit
    if (alternativeDescription) normalized.alternativeDescription = alternativeDescription
    const erpDescription = String(row.DescricaoCadastro || '').trim()
    if (erpDescription) normalized.erpDescription = erpDescription
    const pdvDescription = String(row.DescricaoPDV || '').trim()
    if (pdvDescription) normalized.pdvDescription = pdvDescription
    if (classification01) normalized.classification01 = classification01
    if (classification02) normalized.classification02 = classification02
    if (classification03) normalized.classification03 = classification03
    if (classification04) normalized.classification04 = classification04
    if (category) normalized.category = category
    if (syncOption) normalized.syncOption = syncOption
    if (ecommerceDepartment) normalized.ecommerceDepartment = ecommerceDepartment
    if (ecommerceCategory) normalized.ecommerceCategory = ecommerceCategory
    if (ecommerceTags) normalized.ecommerceTags = ecommerceTags

    return normalized
  }

  // Duplicado de proposito do resolveCategory em solidcom-erp.service.ts:
  // e uma funcao pura pequena e estavel, e evita mexer no arquivo do
  // Solidcom (que continua rodando em paralelo) so pra compartilhar 10
  // linhas de regex.
  private resolveCategory(classification01: string, classification02: string): string {
    const source = `${classification01} ${classification02}`.toUpperCase()

    if (/(VINHO|ADEGA|ESPUMANTE|WHISKY|GIN|LICOR)/.test(source)) return 'VINHOS'
    if (/(CHURRAS|ESPETO|CARVAO|ASSADO)/.test(source)) return 'CHURRASCO'
    if (/(ACOUGUE|BOVIN|SUIN|FRANG|AVE|CARNE|PEIXE)/.test(source)) return 'CARNES_DIA_A_DIA'
    if (/(PADAR|PANIFIC|PAES|BOLO|MASSA FRESCA)/.test(source)) return 'PADARIA'
    if (/(BEBID|REFRIGERANTE|SUCO|CERVEJA|AGUA|ENERGETICO)/.test(source)) return 'BEBIDAS'
    if (/(BISCOITO|DOCE|CHOCOL|BALA|BOMBON|CONFEIT|GULOSEIMA)/.test(source)) return 'GULOSEIMAS'
    if (/(CONGELAD|PRONTO|SNACK|LANCH|SANDUICHE|MARMITA)/.test(source)) return 'CONSUMO_RAPIDO'

    return 'GERAL'
  }

  /** `true` quando o conector tem endereco E credencial. Nao faz requisicao. */
  isConfigured(): boolean {
    const url = process.env.ANTENOR_API_URL
    if (!url || !process.env.ANTENOR_API_KEY) return false
    // Em https o certificado tambem e requisito, nao detalhe de configuracao.
    if (url.startsWith('https://') && !process.env.ANTENOR_API_CA_PATH) return false
    return true
  }
}
