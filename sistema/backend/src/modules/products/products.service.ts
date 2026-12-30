import { promoDayFor } from '../../common/promo-day'
import { spDay } from '../../common/delivery-hours'
import { createHash } from 'crypto'
import { copyFileSync, existsSync } from 'fs'
import { join } from 'path'
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { PrismaService } from '../../common/prisma.service'
import { CreateProductDto } from './dto/create-product.dto'
import { UpdateProductDto } from './dto/update-product.dto'
import { SolidcomERPService, type ERPProduct } from '../../modules/integrations/solidcom-erp.service'
import { AntenorApiService } from '../../modules/integrations/antenor-api.service'
import { AuditLogService } from '../audit-log/audit-log.service'
import { ProductSearchService } from './product-search.service'
import { Prisma } from '@prisma/client'
import { IntegrationModulesService } from '../../modules/integrations/integration-modules.service'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'
import { productIdsMatchingText } from '../../common/unaccent-search'
import {
  applySiteVisibility,
  isProductSellable,
  isSempreValidadoPeloMostruario,
  parseMostruarioSalvos,
  resolveSiteVisibility,
} from '../../common/product-availability'
import { normalizeSaleWeekdays } from '../../common/sale-days'
import { sanitizeWineProfile } from '../../common/wine-profile'
import { eansWithPhoto, photoVersion } from '../../common/product-photos'
import { notOfferedCategoryCodes } from '../../common/not-offered-categories'
import { resolveEffectiveFractional, type FractionalSource } from '../../common/fractional.util'
import { buildCategoryAgeVerificationFlags, productRequiresAgeVerification } from '../../common/age-verification'
import { cached, invalidateCached } from '../../common/memory-cache'
import { RETURN_TO_SITE_DAYS, brtDatePlus, dayAfter, motivoDaRecusa } from '../../common/return-to-site'

// Categorias que combinam com cada categoria no "compre junto" (ordem = prioridade).
const COMPLEMENTARY_CATEGORIES: Record<string, string[]> = {
  // Vinho: a missao queijos-e-vinhos ja traz queijo/salame; laticinio generico (iogurte, Toddynho) nao combina.
  ADEGA_VINHOS_ESPUMANTES: [],
  QUEIJOS_FRIOS_LATICINIOS: ['ADEGA_VINHOS_ESPUMANTES', 'PADARIA_CONFEITARIA_CAFE'],
  ACOUGUE_CHURRASCO: ['HORTIFRUTI_ORGANICOS', 'CERVEJAS_CHOPP'],
  CERVEJAS_CHOPP: ['ACOUGUE_CHURRASCO', 'DOCES_CHOCOLATES_SNACKS'],
  DESTILADOS_COQUETEIS: ['SUCOS_REFRIGERANTES', 'DOCES_CHOCOLATES_SNACKS'],
  PADARIA_CONFEITARIA_CAFE: ['QUEIJOS_FRIOS_LATICINIOS'],
  HORTIFRUTI_ORGANICOS: ['ACOUGUE_CHURRASCO', 'MERCEARIA_DESPENSA'],
  MERCEARIA_DESPENSA: ['HORTIFRUTI_ORGANICOS'],
  CONGELADOS_PRATICOS: ['SUCOS_REFRIGERANTES'],
  SUCOS_REFRIGERANTES: ['DOCES_CHOCOLATES_SNACKS'],
  DOCES_CHOCOLATES_SNACKS: ['SUCOS_REFRIGERANTES'],
  LIMPEZA_CUIDADOS_DA_CASA: ['BAZAR_UTILIDADES'],
  HIGIENE_PERFUMARIA: ['BEBE_INFANTIL'],
}

// Missoes (tagsEcommerce da AntenorApi) que viram titulo da vitrine na pagina
// do produto. Mesma ordem do MISSIONS de frontend/src/pages/ProductDetail.tsx.
const MISSION_TAGS = ['churrasco', 'queijos-e-vinhos', 'boteco-em-casa', 'cafe-da-manha', 'lanche-rapido', 'sobremesa']

/** Sorteio estavel (FNV-1a): mesma ordem no dia, outra no dia seguinte. */
const dailyHash = (text: string) => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const RECOMMENDATION_SELECT = {
  id: true,
  ean: true,
  erpProductId: true,
  name: true,
  category: true,
  tags: true,
  titleMask: true,
  titleMaskShort: true,
  price: true,
  promotionalPrice: true,
  unit: true,
  badges: true,
  stock: true,
  // Sem syncOption o card trata SEMPRE com estoque negativo (banana, 28/09) como indisponivel.
  syncOption: true,
  isFractional: true,
  fractionStep: true,
  manualIsFractional: true,
  manualFractionStep: true,
  saleWeekdays: true,
} as const

type ParsedSearch = {
  text: string
  category?: string
  minPrice?: number
  maxPrice?: number
  excludes: string[]
}

type MercadologicalFilters = {
  classification01?: string
  classification02?: string
  classification03?: string
  classification04?: string
}

type ProductTenantContext = Pick<TenantContext, 'tenantId' | 'storeId'>

/**
 * Refino da lista do Mercado (revisao de UI/UX, 07/10/2026): ordenar,
 * "so ofertas" e secao do departamento (o `ecommerceCategory` da AntenorApi:
 * Bovinos, Linguicas & Especiais, Aves...). Sem nada disso a lista segue o
 * caminho de sempre (busca por relevancia no Meili, ou o sorteio do dia).
 */
export type ProductListOptions = { sort?: string; onSale?: boolean; section?: string }
export const PRODUCT_LIST_SORTS = ['menor-preco', 'maior-preco', 'desconto', 'az'] as const
type ProductListSort = (typeof PRODUCT_LIST_SORTS)[number]

const effectivePrice = (p: { price: number; promotionalPrice: number | null }) =>
  p.promotionalPrice && p.promotionalPrice > 0 && p.promotionalPrice < p.price ? p.promotionalPrice : p.price
const discountOf = (p: { price: number; promotionalPrice: number | null }) =>
  p.promotionalPrice && p.promotionalPrice > 0 && p.promotionalPrice < p.price ? 1 - p.promotionalPrice / p.price : 0

type ClassificationTreeLeaf = {
  value: string
}

type ClassificationTreeLevel3 = {
  value: string
  children: ClassificationTreeLeaf[]
}

type ClassificationTreeLevel2 = {
  value: string
  children: ClassificationTreeLevel3[]
}

type ClassificationTreeLevel1 = {
  value: string
  children: ClassificationTreeLevel2[]
}

type TaxonomySyncResult = {
  success: true
  skipped?: boolean
  reason?: string
  productsProcessed: number
  productsRecategorized: number
  productsKeptByRegisteredCategory: number
  productsInferredFromClassification: number
  categoriesDetected: number
  categoriesCreated: number
  categoriesUpdated: number
  categoriesSeededForFuture: number
  mercadologicalRoots: number
}

type ProductAvailabilityMetrics = {
  totalActive: number
  outOfStock: number
  lowStockProducts: number
  alwaysEnabledWithZeroStock: number
  inactiveWithStock: number
  uncategorizedProducts: number
}

type CategoryCatalogItem = {
  code: string
  name: string
  keywords: string[]
}

const QUERY_TERM_ALIASES: Record<string, string> = {
  refigerante: 'refrigerante',
  refrijerante: 'refrigerante',
  refri: 'refrigerante',
  bolacha: 'biscoito',
  bixcoito: 'biscoito',
  biscoto: 'biscoito',
  macarao: 'macarrao',
  mucarela: 'mussarela',
  mozarela: 'mussarela',
  acougue: 'açougue',
  acogue: 'açougue',
  acucar: 'açúcar',
  assucar: 'açúcar',
  agua: 'água',
}

const CATEGORY_CATALOG: CategoryCatalogItem[] = [
  { code: 'MERCEARIA', name: 'Mercearia', keywords: ['mercearia', 'conservas', 'cereais', 'graos', 'grãos', 'arroz', 'feijao', 'feijão', 'macarrao'] },
  { code: 'LATICINIOS', name: 'Laticinios', keywords: ['laticinios', 'laticínios', 'queijo', 'iogurte', 'leite', 'refrigerados', 'balcao', 'balcão', 'frios'] },
  { code: 'UTILIDADES', name: 'Utilidades', keywords: ['utilidades', 'hplu', 'descartaveis', 'descartáveis', 'embalagens', 'copo', 'prato', 'aluminio'] },
  { code: 'CONGELADOS', name: 'Congelados', keywords: ['congelado', 'sorvete', 'massa congelada', 'lasanha', 'nuggets'] },
  { code: 'PET_SHOP', name: 'Pet Shop', keywords: ['pet', 'racao', 'ração', 'cachorro', 'gato', 'areia sanitaria', 'areia sanitária'] },
  { code: 'BEBE', name: 'Bebe', keywords: ['bebe', 'bebê', 'infantil', 'fralda', 'lenço umedecido', 'formula infantil'] },
  { code: 'CHURRASCO', name: 'Churrasco', keywords: ['churrasco', 'espeto', 'carvao', 'assado', 'picanha', 'costela'] },
  { code: 'CARNES_DIA_A_DIA', name: 'Carnes Dia a Dia', keywords: ['acougue', 'açougue', 'bovino', 'suino', 'frango', 'carne', 'peixe', 'linguica'] },
  { code: 'PADARIA', name: 'Padaria', keywords: ['padaria', 'panificacao', 'pao', 'pães', 'bolo', 'confeitaria'] },
  { code: 'CONSUMO_RAPIDO', name: 'Consumo Rapido', keywords: ['congelado', 'pronto', 'lanche', 'snack', 'pizza', 'marmita'] },
  { code: 'GULOSEIMAS', name: 'Guloseimas', keywords: ['chocolate', 'doce', 'bala', 'bombom', 'biscoito', 'guloseima'] },
  { code: 'BEBIDAS', name: 'Bebidas', keywords: ['bebida', 'refrigerante', 'suco', 'agua', 'água', 'energetico', 'energético'] },
  { code: 'VINHOS', name: 'Vinhos', keywords: ['vinho', 'adega', 'espumante'] },
  { code: 'DESTILADOS_COQUETEIS', name: 'Destilados e Coqueteis', keywords: ['destilado', 'coquetel', 'aperitivo', 'whisky', 'vodka', 'gin', 'licor', 'cachaca', 'cachaça', 'rum', 'tequila'] },
  { code: 'CERVEJAS', name: 'Cervejas', keywords: ['cerveja', 'lager', 'pilsen', 'ipa', 'long neck', 'chopp'] },
  { code: 'HORTIFRUTI', name: 'Hortifruti', keywords: ['hortifruti', 'fruta', 'verdura', 'legume', 'folhoso'] },
  { code: 'LIMPEZA', name: 'Limpeza', keywords: ['limpeza', 'detergente', 'desinfetante', 'alvejante', 'sabao', 'sabão'] },
  { code: 'HIGIENE_PESSOAL', name: 'Higiene Pessoal', keywords: ['higiene', 'sabonete', 'shampoo', 'desodorante', 'papel higienico', 'papel higiênico'] },
  { code: 'PERFUMARIA', name: 'Perfumaria', keywords: ['perfumaria', 'perfume', 'colonia', 'colônia', 'hidratante', 'maquiagem'] },
  // JON-192: codigo = PADARIA_CONFEITARIA_CAFE, o mesmo que "Padaria &
  // Confeitaria" ja usa (departamento oficial "Padaria, Confeitaria & Café"
  // e um so no CMS) -- keywords extras aqui cobrem so o texto de
  // classificacao livre que a entrada PADARIA acima nao pega.
  { code: 'PADARIA_CONFEITARIA_CAFE', name: 'Cafe da Manha e Matinais', keywords: ['cafe da manha', 'café da manhã', 'matinal', 'matinais', 'achocolatado', 'cereal matinal', 'capsula de cafe', 'cápsula de café'] },
  // JON-192: sem categoria N1 oficial equivalente -- codigo calculado por
  // normalizeCategoryCode(nome do departamento), igual as oficiais.
  { code: 'MUNDO_SAUDAVEL_ESPECIAL', name: 'Mundo Saudavel e Especial', keywords: ['saudavel', 'saudável', 'diet', 'light', 'integral', 'sem gluten', 'sem glúten', 'zero acucar', 'zero açúcar', 'vegano', 'vegetariano', 'fit'] },
]

// JON-192 fase 2 (AEF-045, 18/09/2026): de-para OFICIAL confirmado pelo
// agente da AntenorApi apos saneamento de 16.081 produtos --
// departamentoEcommerce entra direto aqui (match exato, sem keyword) quando
// nao ha mapping legado. Codigo = normalizeCategoryCode(nome da categoria N1
// oficial, ver seed-cms-categories.ts) sempre que existe correspondencia --
// nunca inventar string nova quando a oficial resolve (JON-192, 18/09/2026:
// criei "DESTILADOS"/"LATICINIOS" por engano numa primeira leva, corrigido
// pra DESTILADOS_COQUETEIS/QUEIJOS_FRIOS_LATICINIOS, os codigos reais).
// "Bebidas & Adega" fica de fora deste mapa: e um bucket unico deles, mas
// nossa taxonomia ja separa vinho/cerveja/suco/destilado em categorias N1
// distintas -- ver BEVERAGE_CATEGORIA_TO_CATEGORY, que resolve esse
// departamento por `categoriaEcommerce` (mais fino).
export const DEPARTMENT_TO_CATEGORY: Record<string, string> = {
  'Açougue, Aves & Peixaria': 'ACOUGUE_CHURRASCO',
  'Bebê & Infantil': 'BEBE_INFANTIL',
  'Biscoitos, Doces & Snacks': 'DOCES_CHOCOLATES_SNACKS',
  'Café da Manhã & Matinais': 'PADARIA_CONFEITARIA_CAFE', // mesmo N1 de "Padaria & Confeitaria"
  'Congelados & Pratos Prontos': 'CONGELADOS_PRATICOS',
  'Higiene Pessoal & Perfumaria': 'HIGIENE_PERFUMARIA',
  'Hortifruti & Orgânicos': 'HORTIFRUTI_ORGANICOS',
  'Limpeza & Lavanderia': 'LIMPEZA_CUIDADOS_DA_CASA',
  'Mercearia & Despensa': 'MERCEARIA_DESPENSA',
  'Mundo Saudável & Especial': 'MUNDO_SAUDAVEL_ESPECIAL',
  'Padaria & Confeitaria': 'PADARIA_CONFEITARIA_CAFE',
  'Pet Shop': 'PET_SHOP',
  'Queijos, Frios & Laticínios': 'QUEIJOS_FRIOS_LATICINIOS',
  'Bazar & Utilidades': 'BAZAR_UTILIDADES',
  'Tabacaria (+18)': 'TABACARIA',
}

// JON-192 (18/09/2026, alinhamento AEF-045 14:40/15:15): de-para exato pras
// 5 categoriaEcommerce canonicas do departamento "Bebidas & Adega" --
// confirmado pelo agente da AntenorApi, fecha 100% do catalogo de bebidas
// sem keyword matching. Codigo = categoria N1 oficial correspondente.
export const BEVERAGE_CATEGORIA_TO_CATEGORY: Record<string, string> = {
  'Vinhos & Espumantes': 'ADEGA_VINHOS_ESPUMANTES',
  'Cervejas': 'CERVEJAS_CHOPP',
  'Destilados & Aperitivos': 'DESTILADOS_COQUETEIS',
  'Sucos & Néctares': 'SUCOS_REFRIGERANTES',
  'Refrigerantes': 'SUCOS_REFRIGERANTES',
}

/**
 * Categoria do site a partir da arvore v3 do ERP (Classificacao01/02),
 * desenhada a mao e gravada em 28/09/2026 (ORD-025). Substitui o
 * departamento e-commerce como fonte: ele colocava talharim em Acougue,
 * ervilha seca em Hortifruti e "Cha" bovino em Chas (reclamacao do
 * Jonathan, 29/09). Departamento fora da tabela (ou arvore antiga "04 - ...")
 * devolve undefined e o sync cai no caminho anterior.
 */
const V3_DEPARTMENT_TO_CATEGORY: Record<string, string> = {
  'Açougue e Peixaria': 'ACOUGUE_CHURRASCO',
  'Mercearia Salgada': 'MERCEARIA_DESPENSA',
  'Mercearia Doce': 'MERCEARIA_DESPENSA',
  'Matinais': 'PADARIA_CONFEITARIA_CAFE',
  'Padaria e Confeitaria Própria': 'PADARIA_CONFEITARIA_CAFE',
  'Biscoitos, Snacks e Bomboniere': 'DOCES_CHOCOLATES_SNACKS',
  'Bebidas': 'SUCOS_REFRIGERANTES',
  'Hortifrúti': 'HORTIFRUTI_ORGANICOS',
  'Laticínios e Frios': 'QUEIJOS_FRIOS_LATICINIOS',
  'Congelados': 'CONGELADOS_PRATICOS',
  'Higiene e Beleza': 'HIGIENE_PERFUMARIA',
  'Limpeza': 'LIMPEZA_CUIDADOS_DA_CASA',
  'Bazar e Utilidades': 'BAZAR_UTILIDADES',
  'Bebê e Infantil': 'BEBE_INFANTIL',
  'Pet': 'PET_SHOP',
  'Tabacaria': 'TABACARIA',
}
// Onde o departamento v3 cobre mais de uma categoria do site.
const V3_CATEGORY_OVERRIDES: Record<string, string> = {
  'Adega e Cervejas|Cervejas': 'CERVEJAS_CHOPP',
  'Adega e Cervejas|Vinhos': 'ADEGA_VINHOS_ESPUMANTES',
  'Adega e Cervejas|Destilados': 'DESTILADOS_COQUETEIS',
  'Adega e Cervejas|Licores e Aperitivos': 'DESTILADOS_COQUETEIS',
  'Mercearia Doce|Panificação Industrial': 'PADARIA_CONFEITARIA_CAFE',
  'Mercearia Doce|Doces, Geleias e Compotas': 'DOCES_CHOCOLATES_SNACKS',
}
export function v3CategoryCode(classification01?: string | null, classification02?: string | null): string | undefined {
  const dept = String(classification01 || '').trim()
  const sub = String(classification02 || '').trim()
  return V3_CATEGORY_OVERRIDES[`${dept}|${sub}`] || V3_DEPARTMENT_TO_CATEGORY[dept]
}

/**
 * Categorias do site cobertas por um departamento e-commerce da AntenorApi
 * (null se o nome nao e um departamento). "Bebidas & Adega" cobre 4 categorias
 * nossas. Usado pelo "Ver tudo"/preenchimento das vitrines da home, que antes
 * filtravam pela arvore do ERP (Classificacao01/02) -- ela muda na v3
 * (ORD-025, 28/09/2026) e o departamento e-commerce nao.
 */
export function departmentCategories(department?: string | null): string[] | null {
  const name = String(department || '').trim()
  if (!name) return null
  if (DEPARTMENT_TO_CATEGORY[name]) return [DEPARTMENT_TO_CATEGORY[name]]
  if (name === 'Bebidas & Adega') return [...new Set(Object.values(BEVERAGE_CATEGORIA_TO_CATEGORY))]
  // 30/09/2026: departamento da arvore v3 (ex.: "Adega e Cervejas" = vinho,
  // espumante, destilado e cerveja, SEM suco -- a vitrine "Adega & Bebidas"
  // pelo departamento antigo mostrava suco). Soma a categoria base com as
  // que os overrides do departamento apontam.
  const v3 = [V3_DEPARTMENT_TO_CATEGORY[name], ...Object.entries(V3_CATEGORY_OVERRIDES).filter(([key]) => key.startsWith(`${name}|`)).map(([, code]) => code)].filter(Boolean)
  if (v3.length) return [...new Set(v3)] as string[]
  return null
}

const CLASSIFICATION_ROOT_FALLBACKS: Array<{ pattern: string; category: string }> = [
  { pattern: '01-mercearia salgada', category: 'MERCEARIA' },
  { pattern: '02-mercearia doce', category: 'GULOSEIMAS' },
  { pattern: '03-bebidas', category: 'BEBIDAS' },
  { pattern: '04-hplu', category: 'UTILIDADES' },
  { pattern: '05-acougue', category: 'CARNES_DIA_A_DIA' },
  { pattern: '06-pereciveis', category: 'CONGELADOS' },
  { pattern: '07-laticinios', category: 'LATICINIOS' },
  { pattern: '08-flv', category: 'HORTIFRUTI' },
  { pattern: '10-espaco gourmet', category: 'ESPACO_GOURMET' },
  { pattern: '11-servico', category: 'SERVICO' },
  { pattern: '13-embalagens', category: 'UTILIDADES' },
  { pattern: '98-patrimonial', category: 'PATRIMONIAL' },
]

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name)
  private readonly useLegacyClassificationMappings = process.env.ENABLE_LEGACY_CLASSIFICATION_MAPPINGS === 'true'

  // Estado do job de sync manual disparado pelo admin. Em memoria (nao
  // sobrevive a restart do processo) de proposito -- e so pra dar feedback
  // de "esta rodando" pro botao do admin, nao precisa persistir.
  private syncJob: {
    running: boolean
    startedAt: Date | null
    finishedAt: Date | null
    lastResult: unknown
    lastError: string | null
  } = { running: false, startedAt: null, finishedAt: null, lastResult: null, lastError: null }

  // JON-62 (Auditoria 360, Medium): a trava de "so um sync por vez" morava
  // no scheduler (isRunning) e nao aqui -- o cron chamava syncFromERP/
  // syncRecentFromERP direto, sem passar por startSyncInBackground, entao a
  // trava do scheduler nao via o sync manual e vice-versa. Dois snapshots
  // simultaneos regravavam preco/estoque com o resultado mais antigo por
  // cima do mais novo. Claim unico aqui, compartilhado por TODO caminho de
  // entrada (manual, cron completo, cron incremental).
  private erpSyncRunning = false

  // JON-33 (Auditoria 360): webhook produto.alterado da AntenorApi manda um
  // POST por produto (o debounce de 20s e deles, na origem) -- uma rajada de
  // N produtos alterados no ERP vira N chamadas quase juntas aqui. Sem
  // coalescer, cada uma dispararia o proprio syncRecentFromERP (3s+ cada).
  // Debounce curto (5s) agrupa a rajada numa sync so; se uma mudanca chegar
  // enquanto a sync ja esta rodando (erpSyncRunning), webhookSyncPending
  // garante mais uma rodada em vez de perder a atualizacao.
  // ponytail: se o processo cair no meio do debounce, a mudanca so chega no
  // proximo evento ou no cron horario (rede de seguranca ja existente) --
  // upgrade seria persistir o "pendente" em vez de em memoria.
  private webhookSyncTimer: ReturnType<typeof setTimeout> | null = null
  private webhookSyncing = false
  private webhookSyncPending = false

  scheduleWebhookProductSync(): void {
    // Timer pendente OU sync ja em voo -- os dois casos so marcam "pediu de
    // novo durante a espera" em vez de disparar outra sync em paralelo.
    if (this.webhookSyncTimer || this.webhookSyncing) {
      this.webhookSyncPending = true
      return
    }
    this.webhookSyncTimer = setTimeout(() => this.runWebhookProductSync(), 5000)
  }

  private async runWebhookProductSync(): Promise<void> {
    this.webhookSyncTimer = null
    this.webhookSyncing = true
    try {
      do {
        this.webhookSyncPending = false
        await this.syncRecentFromERP(1)
      } while (this.webhookSyncPending)
    } finally {
      this.webhookSyncing = false
    }
  }

  constructor(
    private prisma: PrismaService,
    private solidcomERPService: SolidcomERPService,
    private antenorApiService: AntenorApiService,
    private auditLogService: AuditLogService,
    private productSearchService: ProductSearchService,
    private integrationModules: IntegrationModulesService,
  ) {}

  /**
   * Vitrine da pagina do produto e do carrinho ("Compre junto" / missao).
   *
   * 07/10/2026 (revisao da pagina do produto): o requeijao mostrava "Cafe da
   * manha completo" com acucar, farinha, arroz e sal. O titulo vinha da missao
   * do produto (tag cafe-da-manha), mas os itens vinham do recuo "categoria"
   * da cesta do PDV -- os basicos que entram em qualquer cupom. Agora:
   * - da cesta, so pares observados (origem "produto");
   * - produto com missao recebe itens DA MISSAO (outra categoria primeiro),
   *   para o titulo dizer a verdade; com menos de 4, cai no compre-junto;
   * - so o que o site ofereceria sozinho: vendavel, com departamento, com foto
   *   e fora de departamento oculto/tabacaria (mesma regra das vitrines);
   * - empate decidido por sorteio do dia, nao por ordem alfabetica (o acucar
   *   ganhava sempre).
   * As tags voltam no item: a loja so usa o titulo da missao quando todos os
   * itens sao dela.
   */
  async getRecommendations(productId: string, limit = 6) {
    const base = await this.prisma.product.findUnique({ where: { id: productId }, select: { category: true, tags: true, erpProductId: true } })
    if (!base) return []
    const baseTags = base.tags ?? []
    const mission = MISSION_TAGS.find((tag) => baseTags.includes(tag))
    const categories = [...(COMPLEMENTARY_CATEGORIES[base.category || ''] || []), base.category].filter(
      (c, i, all): c is string => Boolean(c) && all.indexOf(c) === i,
    )
    const [pairIds, surfaceable] = await Promise.all([
      base.erpProductId ? this.getBasketPairIds(base.erpProductId) : Promise.resolve([] as number[]),
      this.autoSurfaceableFilter(),
    ])
    const reach = [
      ...(mission ? [{ tags: { has: mission } }] : []),
      ...(categories.length ? [{ category: { in: categories } }] : []),
      ...(baseTags.length ? [{ tags: { hasSome: baseTags } }] : []),
      ...(pairIds.length ? [{ erpProductId: { in: pairIds } }] : []),
    ]
    if (reach.length === 0) return []

    const candidates = (
      await this.prisma.product.findMany({
        where: {
          id: { not: productId },
          active: true,
          syncOption: { not: 'NUNCA' },
          AND: [
            { OR: reach },
            { OR: [{ syncOption: 'SEMPRE' }, { AND: [{ syncOption: { in: ['ESTOQUE', 'ESTQOUE'] } }, { stock: { gt: 0 } }] }] },
          ],
        },
        select: RECOMMENDATION_SELECT,
        take: 600,
      })
    ).filter(surfaceable)

    const pairPos = new Map(pairIds.map((id, i) => [id, i]))
    const day = new Date().toISOString().slice(0, 10)
    const draw = (id: string) => dailyHash(`${day}:${productId}:${id}`)
    const isPair = (c: (typeof candidates)[number]) => c.erpProductId != null && pairPos.has(c.erpProductId)
    const byTier = (tier: (c: (typeof candidates)[number]) => number) =>
      candidates
        .map((c) => ({ c, t: tier(c) }))
        .filter(({ t }) => t >= 0)
        .sort((a, b) =>
          a.t - b.t ||
          (pairPos.get(a.c.erpProductId ?? -1) ?? 999) - (pairPos.get(b.c.erpProductId ?? -1) ?? 999) ||
          draw(a.c.id) - draw(b.c.id),
        )
        .map(({ c }) => c)

    // Missao: par real da missao, depois outra categoria, depois a propria.
    const missionItems = mission
      ? byTier((c) => (!c.tags.includes(mission) ? -1 : isPair(c) ? 0 : c.category !== base.category ? 1 : 2))
      : []
    const picked =
      missionItems.length >= 4
        ? missionItems
        : byTier((c) => {
            if (isPair(c)) return 0
            if (c.tags.some((t) => baseTags.includes(t)) && c.category !== base.category) return 1
            const pos = categories.indexOf(c.category)
            return pos === -1 ? -1 : 2 + pos
          })

    return picked.slice(0, limit).map(({ category: _category, ...item }) => this.toCustomerFacingProduct(item))
  }

  // ponytail: cache em memoria de 1 h por produto (o indice da cesta muda uma
  // vez por noite); por processo, some no restart -- suficiente para uma VPS.
  private basketCache = new Map<number, { at: number; ids: number[] }>()

  /** Pares observados nos cupons do PDV (AntenorApi /cesta, origem "produto"), na ordem da API. */
  private async getBasketPairIds(erpProductId: number): Promise<number[]> {
    let cached = this.basketCache.get(erpProductId)
    if (!cached || Date.now() - cached.at > 3_600_000) {
      try {
        const cesta = await this.antenorApiService.getCesta(erpProductId, 12)
        // O recuo "categoria" traz os basicos de qualquer cesta (acucar, arroz,
        // sal no requeijao): fica de fora, como ja ficava na v2.
        cached = { at: Date.now(), ids: (cesta.itens || []).filter((i) => i.origem === 'produto').map((i) => i.cdProduto) }
      } catch (error) {
        this.logger.warn(`cesta_indisponivel produto=${erpProductId}: ${error instanceof Error ? error.message : error}`)
        cached = { at: Date.now(), ids: [] }
      }
      this.basketCache.set(erpProductId, cached)
    }
    return cached.ids
  }

  // ponytail: departamento e foto mudam pouco; 60 s por processo.
  private surfaceCache: { at: number; mapped: Set<string>; photos: Set<string> } | null = null

  /** O que o site oferece sozinho: com departamento, com foto e fora de departamento oculto. */
  private async autoSurfaceableFilter() {
    if (!this.surfaceCache || Date.now() - this.surfaceCache.at > 60_000) {
      const rows = await this.prisma.productCategoryMapping.findMany({ select: { ean: true } })
      this.surfaceCache = { at: Date.now(), mapped: new Set(rows.map((r) => r.ean)), photos: eansWithPhoto() }
    }
    const { mapped, photos } = this.surfaceCache
    const notOffered = await notOfferedCategoryCodes(this.prisma)
    return (p: { ean: string; category: string | null }) => mapped.has(p.ean) && photos.has(p.ean) && !notOffered.has(String(p.category || ''))
  }

  async findAllAdmin(
    page = 1,
    limit = 10,
    search?: string,
    classification01?: string,
    classification02?: string,
    classification03?: string,
    classification04?: string,
    outOfStock?: boolean,
    inactive?: boolean,
    uncategorized?: boolean,
    context?: Partial<ProductTenantContext>,
  ) {
    const safePage = Math.max(1, page)
    const safeLimit = Math.max(1, Math.min(100, limit))
    const skip = (safePage - 1) * safeLimit

    const classificationFilters = [classification01, classification02, classification03, classification04]
      .filter((value): value is string => Boolean(value && value.trim()))
      .map<Prisma.ProductWhereInput>((value) => ({
        OR: [
          { classification01: { contains: value, mode: Prisma.QueryMode.insensitive } },
          { classification02: { contains: value, mode: Prisma.QueryMode.insensitive } },
          { classification03: { contains: value, mode: Prisma.QueryMode.insensitive } },
          { classification04: { contains: value, mode: Prisma.QueryMode.insensitive } },
        ],
      }))

    const where: Prisma.ProductWhereInput = { ...tenantStoreWhere(context) }
    const andFilters: Prisma.ProductWhereInput[] = []

    // Tokenizado: "abacaxi kg" vira AND(abacaxi, kg) em vez de exigir a frase
    // inteira contigua -- sem isso "Abacaxi kg" nao batia com produtos onde o
    // ERP grava a unidade solta no nome (ex.: "Abacaxi Kg Extra").
    const searchTokens = (search || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (searchTokens.length > 0) {
      const idsByToken = await Promise.all(searchTokens.map((token) => productIdsMatchingText(this.prisma, token)))
      andFilters.push(
        ...searchTokens.map<Prisma.ProductWhereInput>((token, i) => ({
          OR: [
            { id: { in: idsByToken[i] } },
            { ean: { contains: token, mode: 'insensitive' } },
            { secondaryEans: { has: token } },
            { unit: { contains: token, mode: 'insensitive' } },
          ],
        })),
      )
    }

    if (classificationFilters.length > 0) {
      andFilters.push({ AND: classificationFilters })
    }

    if (outOfStock) {
      andFilters.push({
        OR: [
          { stock: { lte: 0 } },
          { stock: null },
        ],
      })
    }

    if (inactive) {
      andFilters.push({ active: false })
    }

    if (uncategorized) {
      // "Sem categoria" precisa refletir a fonte de verdade da taxonomia --
      // product_category_mappings (ean -> categoria N1 oficial) -- nao o
      // campo legado `category`, que fica "GERAL" em ~99,8% do catalogo
      // independente de o produto ja estar mapeado ou nao (ver
      // CategoriesService.findCommercialTaxonomy). Filtrar por `category`
      // marcava quase o catalogo inteiro como sem categoria, mesmo produto
      // ja mapeado nas 17 categorias oficiais.
      const mappedEans = await this.prisma.productCategoryMapping.findMany({ select: { ean: true } })
      andFilters.push({ ean: { notIn: mappedEans.map((m) => m.ean) } })
    }

    if (andFilters.length > 0) {
      where.AND = andFilters
    }

    let data: Awaited<ReturnType<typeof this.prisma.product.findMany>>
    let total: number

    if (searchTokens.length > 0) {
      // Relevancia so da pra calcular em memoria (disponibilidade e "comeca
      // com" nao sao expressaveis num orderBy do Prisma) -- busca traz um lote
      // generoso, ordena aqui e so entao pagina. RELEVANCE_CANDIDATES_CAP
      // limita o pior caso (termo muito generico casando milhares de linhas);
      // acima do teto a pagina ainda funciona, so perde ranking fino no fim.
      const RELEVANCE_CANDIDATES_CAP = 1000
      // Sem acento dos dois lados: "limao" tem que ranquear "Limão kg" no topo.
      const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
      const searchLower = fold(search!.trim())
      const [candidates, count] = await this.prisma.$transaction([
        this.prisma.product.findMany({ where, take: RELEVANCE_CANDIDATES_CAP }),
        this.prisma.product.count({ where }),
      ])

      const ranked = candidates
        .map((product) => {
          const nameLower = fold(product.name || '')
          const isAvailable =
            product.active &&
            (String(product.syncOption || '').toUpperCase() === 'SEMPRE' || Number(product.stock || 0) > 0)
          const startsWithSearch = nameLower.startsWith(searchLower)
          return { product, isAvailable, startsWithSearch }
        })
        .sort((a, b) => {
          if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1
          if (a.startsWithSearch !== b.startsWithSearch) return a.startsWithSearch ? -1 : 1
          return (a.product.name || '').localeCompare(b.product.name || '', 'pt-BR')
        })

      data = ranked.slice(skip, skip + safeLimit).map((r) => r.product)
      total = count
    } else {
      const [rows, count] = await this.prisma.$transaction([
        this.prisma.product.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: safeLimit,
        }),
        this.prisma.product.count({ where }),
      ])
      data = rows
      total = count
    }

    return {
      data,
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit) || 1,
    }
  }

  async getMercadologicalTree(): Promise<{ data: ClassificationTreeLevel1[] }> {
    const rows = await this.prisma.product.findMany({
      where: {
        active: true,
      },
      select: {
        classification01: true,
        classification02: true,
        classification03: true,
        classification04: true,
      },
      orderBy: [{ classification01: 'asc' }, { classification02: 'asc' }, { classification03: 'asc' }, { classification04: 'asc' }],
    })

    const level1Map = new Map<string, ClassificationTreeLevel1>()

    for (const row of rows) {
      const c1 = row.classification01?.trim()
      const c2 = row.classification02?.trim()
      const c3 = row.classification03?.trim()
      const c4 = row.classification04?.trim()

      if (!c1) continue

      let level1 = level1Map.get(c1)
      if (!level1) {
        level1 = { value: c1, children: [] }
        level1Map.set(c1, level1)
      }

      if (!c2) continue

      let level2 = level1.children.find((item) => item.value === c2)
      if (!level2) {
        level2 = { value: c2, children: [] }
        level1.children.push(level2)
      }

      if (!c3) continue

      let level3 = level2.children.find((item) => item.value === c3)
      if (!level3) {
        level3 = { value: c3, children: [] }
        level2.children.push(level3)
      }

      if (!c4) continue

      if (!level3.children.some((item) => item.value === c4)) {
        level3.children.push({ value: c4 })
      }
    }

    return {
      data: [...level1Map.values()],
    }
  }

  async syncTaxonomyFromProducts(): Promise<TaxonomySyncResult> {
    if (!(await this.resolveCatalogSource())) {
      return {
        success: true,
        skipped: true,
        reason: 'Nenhum conector de ERP habilitado (Solidcom ou AntenorApi)',
        productsProcessed: 0,
        productsRecategorized: 0,
        productsKeptByRegisteredCategory: 0,
        productsInferredFromClassification: 0,
        categoriesDetected: 0,
        categoriesCreated: 0,
        categoriesUpdated: 0,
        categoriesSeededForFuture: 0,
        mercadologicalRoots: 0,
      }
    }

    const products = await this.prisma.product.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        alternativeDescription: true,
        category: true,
        classification01: true,
        classification02: true,
        classification03: true,
        classification04: true,
      },
    })

    const idsByCategory = new Map<string, string[]>()
    let productsKeptByRegisteredCategory = 0
    let productsInferredFromClassification = 0

    for (const product of products) {
      const storedCategory = (product.category || '').trim().toUpperCase() || 'NAO_CLASSIFICADO'
      const currentCategory = this.normalizeCategory(product.category) || 'NAO_CLASSIFICADO'
      const hasRegisteredCategory = !this.isPlaceholderCategory(currentCategory)
      const inferredCategory = this.inferCategoryFromMercadologicalPath(
        product.classification01,
        product.classification02,
        product.classification03,
        product.classification04,
        product.name,
        product.alternativeDescription,
      )
      const nextCategory = hasRegisteredCategory ? currentCategory : inferredCategory

      if (hasRegisteredCategory) {
        productsKeptByRegisteredCategory += 1
      } else if (!this.isPlaceholderCategory(inferredCategory)) {
        productsInferredFromClassification += 1
      }

      if (!nextCategory) continue
      if (nextCategory === currentCategory && storedCategory === nextCategory) continue

      const bucket = idsByCategory.get(nextCategory) || []
      bucket.push(product.id)
      idsByCategory.set(nextCategory, bucket)
    }

    let productsRecategorized = 0
    for (const [category, ids] of idsByCategory.entries()) {
      if (ids.length === 0) continue
      const updateResult = await this.prisma.product.updateMany({
        where: { id: { in: ids } },
        data: { category },
      })
      productsRecategorized += updateResult.count
    }

    // ATENCAO: syncTaxonomyFromProducts() NUNCA deve criar/atualizar linhas em
    // categories_cms (model `Category`). As 17 categorias comerciais oficiais
    // sao geridas exclusivamente por seed-cms-categories.ts + CRUD do admin.
    // Ate 22/08/2026 este metodo tambem fazia upsert de uma `Category` pra
    // CADA classificacao bruta do ERP encontrada em `product.category`
    // (~70 codigos como "Bazar", "Bebe", "Carnes Dia a Dia") com
    // priority=0 -- eram as categorias zumbi que lotavam a barra de pilulas
    // do /mercado e empurravam as 17 oficiais pro fim da lista no admin.
    // seed-cms-categories.ts ja purga essas zumbis quando rodado, mas a
    // proxima sync (roda sozinha, ver ERP_SYNC_CRON) as recriava na hora.
    const groupedCategories = await this.prisma.product.groupBy({
      by: ['category'],
      where: {
        active: true,
      },
      _count: { _all: true },
      orderBy: { category: 'asc' },
    })

    const categoriesCreated = 0
    const categoriesUpdated = 0

    const tree = await this.getMercadologicalTree()

    return {
      success: true,
      productsProcessed: products.length,
      productsRecategorized,
      productsKeptByRegisteredCategory,
      productsInferredFromClassification,
      categoriesDetected: groupedCategories.length,
      categoriesCreated,
      categoriesUpdated,
      categoriesSeededForFuture: 0,
      mercadologicalRoots: tree.data.length,
    }
  }

  async findAll(
    search?: string,
    page = 1,
    limit = 80,
    category?: string,
    minPrice?: number,
    maxPrice?: number,
    classification01?: string,
    classification02?: string,
    classification03?: string,
    classification04?: string,
    context?: Partial<ProductTenantContext>,
    tag?: string,
    options: ProductListOptions = {},
  ) {
    const sort = (PRODUCT_LIST_SORTS as readonly string[]).includes(options.sort || '') ? (options.sort as ProductListSort) : undefined
    const section = options.section?.trim() || undefined
    const onSale = Boolean(options.onSale)
    const refined = Boolean(sort || section || onSale)
    const safePage = Math.max(1, page)
    const safeLimit = Math.max(1, Math.min(100, limit))
    const skip = (safePage - 1) * safeLimit
    const parsed = this.parseSearchQuery(search)
    // Link de vitrine com o nome de um departamento e-commerce em
    // classification01 ("Bebidas & Adega"): filtra pelas categorias do site,
    // nao pela arvore do ERP. Ver departmentCategories().
    const deptCategories = departmentCategories(classification01)
    if (deptCategories) classification01 = undefined
    const effectiveCategory = this.normalizeCategory(category || parsed.category)
    const effectiveMinPrice = typeof minPrice === 'number' ? minPrice : parsed.minPrice
    const effectiveMaxPrice = typeof maxPrice === 'number' ? maxPrice : parsed.maxPrice
    const mercadologicalFilters: MercadologicalFilters = {
      classification01: this.normalizeClassificationFilter(classification01),
      classification02: this.normalizeClassificationFilter(classification02),
      classification03: this.normalizeClassificationFilter(classification03),
      classification04: this.normalizeClassificationFilter(classification04),
    }
    const effectiveParsed: ParsedSearch = {
      ...parsed,
      minPrice: effectiveMinPrice,
      maxPrice: effectiveMaxPrice,
    }

    // Regra global do storefront: só exibe produtos que estejam em pelo menos
    // um mapeamento de classificação -> categoria.
    const storefrontVisibilityFilter = await this.buildStorefrontVisibilityFilterByMappings()
    if (!storefrontVisibilityFilter) {
      return { data: [], page: safePage, limit: safeLimit, total: 0, hasNextPage: false }
    }

    // Quando uma categoria é selecionada, usa mapeamentos manuais.
    // Se não há mapeamentos para a categoria, retorna vazio (produto não mapeado fica oculto).
    let categoryMappingFilter: Record<string, any> | null | undefined = undefined
    if (effectiveCategory && !mercadologicalFilters.classification01) {
      categoryMappingFilter = await this.buildCategoryFilterFromMappings(effectiveCategory)
      if (categoryMappingFilter === null) {
        // Categoria existe mas não tem mapeamentos — retorna vazio
        return { data: [], page: safePage, limit: safeLimit, total: 0, hasNextPage: false }
      }
    }

    // Busca via MeiliSearch: typo tolerance ("fango"->frango), sinonimos e
    // ranking por relevancia. Ligado por env (USE_MEILISEARCH=true) e so quando
    // o servico esta habilitado (MEILI_HOST presente). Se o Meili falhar ou
    // devolver 0, `searchProducts` retorna null e a busca cai no Postgres —
    // nenhum risco em ligar antes de o indice/credencial estarem 100%.
    const useSearchBackend =
      String(process.env.USE_MEILISEARCH || '').toLowerCase() === 'true' &&
      this.productSearchService.isEnabled()
    if (parsed.text && parsed.excludes.length === 0 && useSearchBackend && !tag && !deptCategories && !refined) {
      const meili = await this.productSearchService.searchProducts(parsed.text, safePage, safeLimit, {
        tenantId: context?.tenantId,
        storeId: context?.storeId,
        category: effectiveCategory,
        minPrice: effectiveMinPrice,
        maxPrice: effectiveMaxPrice,
        classification01: mercadologicalFilters.classification01,
        classification02: mercadologicalFilters.classification02,
        classification03: mercadologicalFilters.classification03,
        classification04: mercadologicalFilters.classification04,
      })
      if (meili && meili.total > 0) {
        return {
          ...meili,
          data: (meili.data as any[]).map((item) => this.toCustomerFacingProduct(item)),
        }
      }
    }

    // Busca textual acento-insensivel. O caminho Prisma (contains/ILIKE) e
    // case-insensitive mas NAO ignora acento: "moido" nao achava "Patinho
    // Bovino Moído". Fora de uma categoria mapeada, usa o match por regex (~*)
    // que trata as duas grafias e ja respeita a visibilidade do storefront.
    if (parsed.text && categoryMappingFilter === undefined && !tag && !deptCategories && !refined) {
      const accentAware = await this.findAllAccentTolerant(
        effectiveParsed,
        safePage,
        safeLimit,
        effectiveCategory,
        mercadologicalFilters,
        context,
      )
      return {
        ...accentAware,
        data: (accentAware.data as any[]).map((item) => this.toCustomerFacingProduct(item)),
      }
    }

    // Com refino e termo de busca, o texto casa sem acento (mesma regra do
    // admin): "moido" acha "Moído". Cada palavra precisa aparecer.
    const textIds = refined && parsed.text
      ? await Promise.all(parsed.text.split(/\s+/).filter(Boolean).map((token) => productIdsMatchingText(this.prisma, token)))
      : null
    const where = this.buildPrismaWhere(
      textIds ? { ...effectiveParsed, text: '' } : effectiveParsed,
      effectiveCategory,
      mercadologicalFilters,
      textIds ? new Set() : await notOfferedCategoryCodes(this.prisma),
    )
    Object.assign(where, tenantStoreWhere(context))
    if (textIds) {
      const [first = [], ...rest] = textIds
      const matching = first.filter((id) => rest.every((ids) => ids.includes(id)))
      where['AND'] = [...(where['AND'] || []), { id: { in: matching } }]
    }
    if (section) where['AND'] = [...(where['AND'] || []), { ecommerceCategory: section }]
    if (onSale) where['AND'] = [...(where['AND'] || []), { promotionalPrice: { gt: 0 } }]

    // Enforce de visibilidade global por mapeamento (desktop + mobile)
    where['AND'] = [...(where['AND'] || []), storefrontVisibilityFilter]

    // JON-198 (21/09/2026): "Ver tudo" das Vitrines Inteligentes (AEF-037)
    // linkava sempre pro /mercado generico -- a AntenorApi manda `valorFiltro`
    // (a tag do carrossel, ex.: "churrasco-nobre") em `linkVerTudo`, mas
    // ninguem filtrava por ela. So aplica no branch sem termo de busca (o
    // caso real do clique "ver tudo", que nunca manda `search`).
    if (tag) {
      where['AND'] = [...(where['AND'] || []), { tags: { has: tag } }]
    }
    if (deptCategories) {
      where['AND'] = [...(where['AND'] || []), { category: { in: deptCategories } }]
    }

    // Sobrepõe o filtro de categoria pelos mapeamentos manuais se disponível
    if (categoryMappingFilter !== undefined) {
      delete where['category']
      where['AND'] = [...(where['AND'] || []), categoryMappingFilter]
    }

    // Sem termo de busca (ex.: categoria "Todos"), ordem alfabetica pura sempre
    // empilhava os mesmos produtos "A..." no topo -- morto comercialmente.
    // Embaralha por um hash estavel (id + semente do dia): a ordem muda todo
    // dia mas fica FIXA durante o dia inteiro, entao paginacao/scroll infinito
    // nao pula nem duplica item entre uma pagina e outra. So busca os ids
    // (`select`) pra ordenar -- as colunas completas so sao lidas depois, so
    // pros ids da pagina atual.
    // ponytail: ordena a lista inteira de ids em JS a cada pagina -- ok pro
    // tamanho atual do catalogo, trocar por coluna materializada
    // (ex.: sortRank recalculado 1x/dia num cron) se o catalogo crescer muito.
    // 07/10/2026: produto sem foto ia para o topo da lista ("Fita Adesiva" com
    // a imagem cinza logo no 2o card). No sorteio do dia, quem tem foto vem
    // antes. Com `sort`, a ordem pedida pelo cliente.
    const daySeed = new Date().toISOString().slice(0, 10)
    const withPhoto = eansWithPhoto()
    const idRows = (
      await this.prisma.product.findMany({ where, select: { id: true, ean: true, name: true, price: true, promotionalPrice: true } })
    ).filter((row) => !onSale || discountOf(row) > 0)
    const keyed = idRows.map((row) => ({ ...row, key: createHash('md5').update(row.id + daySeed).digest('hex'), photo: withPhoto.has(row.ean) ? 0 : 1 }))
    const byDay = (a: (typeof keyed)[number], b: (typeof keyed)[number]) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    const comparators: Record<ProductListSort | 'recomendados', (a: (typeof keyed)[number], b: (typeof keyed)[number]) => number> = {
      recomendados: (a, b) => a.photo - b.photo || byDay(a, b),
      'menor-preco': (a, b) => effectivePrice(a) - effectivePrice(b) || a.photo - b.photo,
      'maior-preco': (a, b) => effectivePrice(b) - effectivePrice(a) || a.photo - b.photo,
      desconto: (a, b) => discountOf(b) - discountOf(a) || a.photo - b.photo || byDay(a, b),
      az: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
    }
    const orderedIds = keyed.sort(comparators[sort || 'recomendados']).map((row) => row.id)
    const total = orderedIds.length
    const pageIds = orderedIds.slice(skip, skip + safeLimit)

    const rows = pageIds.length
      ? await this.prisma.product.findMany({ where: { id: { in: pageIds } } })
      : []
    const rowsById = new Map(rows.map((row) => [row.id, row]))
    const data = pageIds.map((id) => rowsById.get(id)).filter((row): row is (typeof rows)[number] => Boolean(row))

    return {
      data: data.map((item) => this.toCustomerFacingProduct(item)),
      page: safePage,
      limit: safeLimit,
      total,
      hasNextPage: safePage * safeLimit < total,
    }
  }

  /**
   * Secoes de um departamento para os chips do Mercado (07/10/2026): o
   * `ecommerceCategory` dos produtos que o site mostra naquele departamento,
   * com a contagem. "Acougue" vira Bovinos, Linguicas & Especiais, Suinos...
   */
  async getSections(category?: string) {
    const effectiveCategory = this.normalizeCategory(category)
    if (!effectiveCategory) return []
    const visibility = await this.buildStorefrontVisibilityFilterByMappings()
    const mapping = await this.buildCategoryFilterFromMappings(effectiveCategory)
    if (!visibility || mapping === null) return []
    const where = this.buildPrismaWhere({ text: '', excludes: [] }, mapping === undefined ? effectiveCategory : undefined, undefined, new Set())
    where['AND'] = [...(where['AND'] || []), visibility, ...(mapping ? [mapping] : [])]
    const rows = await this.prisma.product.groupBy({ by: ['ecommerceCategory'], where, _count: { _all: true } })
    return rows
      .filter((row) => row.ecommerceCategory)
      .map((row) => ({ name: row.ecommerceCategory as string, count: row._count._all }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'))
  }

  /**
   * Lista produtos em promocao ativa (promotionalPrice < price) para a pagina
   * /promocoes do storefront. Endpoint dedicado em vez de reaproveitar findAll:
   * findAll pagina por padrao (80 itens) e o filtro era aplicado no cliente
   * sobre essa pagina -- com o catalogo tendo milhares de produtos, as poucas
   * promocoes ativas quase nunca caiam nos primeiros 80 resultados e a pagina
   * aparecia "sem promocoes" mesmo havendo ofertas reais no catalogo.
   */
  async findPromotions(context?: Partial<ProductTenantContext>) {
    const storefrontVisibilityFilter = await this.buildStorefrontVisibilityFilterByMappings()
    if (!storefrontVisibilityFilter) return []

    const candidates = await this.prisma.product.findMany({
      where: {
        ...tenantStoreWhere(context),
        active: true,
        promotionalPrice: { not: null, gt: 0 },
        // 03/10/2026: sem isto a vitrine de ofertas mostrava produto que o ERP
        // marca como "nunca na internet" ou sem estoque -- o cliente abria e via
        // "Indisponivel" (energetico Baly do encarte de fim de semana).
        AND: [
          storefrontVisibilityFilter,
          { syncOption: { not: 'NUNCA' } },
          { OR: [{ syncOption: 'SEMPRE' }, { AND: [{ syncOption: { in: ['ESTOQUE', 'ESTQOUE'] } }, { stock: { gt: 0 } }] }] },
        ],
      },
      orderBy: { name: 'asc' },
    })

    return candidates
      .filter((p) => Number(p.promotionalPrice) > 0 && Number(p.promotionalPrice) < Number(p.price))
      .map((item) => this.toCustomerFacingProduct(item))
  }

  private toAccentInsensitiveRegex(term: string) {
    const escaped = term
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '.*')

    return escaped
      .replace(/[aáàâãä]/gi, '[aáàâãä]')
      .replace(/[eéèêë]/gi, '[eéèêë]')
      .replace(/[iíìîï]/gi, '[iíìîï]')
      .replace(/[oóòôõö]/gi, '[oóòôõö]')
      .replace(/[uúùûü]/gi, '[uúùûü]')
      .replace(/[cç]/gi, '[cç]')
  }

  // JON-142 (Auditoria 360, High): esta busca raw SQL nao filtrava por
  // tenant/store -- caminho Prisma (buildPrismaWhere, mais abaixo em findAll)
  // ja aplica tenantStoreWhere(context), so este SELECT bruto ficou de fora.
  private async findAllAccentTolerant(
    parsed: ParsedSearch,
    page: number,
    limit: number,
    category?: string,
    mercadologicalFilters?: MercadologicalFilters,
    context?: Partial<ProductTenantContext>,
  ) {
    const offset = (page - 1) * limit
    const regex = this.toAccentInsensitiveRegex(parsed.text)
    const excludes = parsed.excludes.map((term) => this.toAccentInsensitiveRegex(term)).filter(Boolean)
    const tenantId = context?.tenantId || null
    const storeId = context?.storeId || null

    const data = await this.prisma.$queryRaw<any[]>`
      SELECT *
      FROM "products"
      WHERE "active" = true
        AND "syncOption" != 'NUNCA'
        AND (${tenantId}::text IS NULL OR "tenantId" = ${tenantId})
        AND (${storeId}::text IS NULL OR "storeId" = ${storeId})
        AND (("syncOption" = 'SEMPRE') OR ("syncOption" IN ('ESTOQUE', 'ESTQOUE') AND COALESCE("stock", 0) > 0))
        AND (${category}::text IS NULL OR "category" = ${category})
        AND (${parsed.minPrice}::double precision IS NULL OR "price" >= ${parsed.minPrice})
        AND (${parsed.maxPrice}::double precision IS NULL OR "price" <= ${parsed.maxPrice})
        AND (${mercadologicalFilters?.classification01 || null}::text IS NULL OR "classification01" ILIKE '%' || ${mercadologicalFilters?.classification01 || null} || '%')
        AND (${mercadologicalFilters?.classification02 || null}::text IS NULL OR "classification02" ILIKE '%' || ${mercadologicalFilters?.classification02 || null} || '%')
        AND (${mercadologicalFilters?.classification03 || null}::text IS NULL OR "classification03" ILIKE '%' || ${mercadologicalFilters?.classification03 || null} || '%')
        AND (${mercadologicalFilters?.classification04 || null}::text IS NULL OR "classification04" ILIKE '%' || ${mercadologicalFilters?.classification04 || null} || '%')
        AND (
          "name" ~* ${regex}
          OR COALESCE("alternativeDescription", '') ~* ${regex}
          OR "ean" ILIKE ${`%${parsed.text}%`}
        )
        AND (
          ${excludes.length} = 0
          OR NOT EXISTS (
            SELECT 1
            FROM unnest(${excludes}::text[]) AS ex(pattern)
            WHERE "name" ~* ex.pattern OR COALESCE("alternativeDescription", '') ~* ex.pattern
          )
        )
      ORDER BY "name" ASC
      OFFSET ${offset}
      LIMIT ${limit}
    `

    const totalRows = await this.prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COUNT(*)::bigint AS total
      FROM "products"
      WHERE "active" = true
        AND "syncOption" != 'NUNCA'
        AND (${tenantId}::text IS NULL OR "tenantId" = ${tenantId})
        AND (${storeId}::text IS NULL OR "storeId" = ${storeId})
        AND (("syncOption" = 'SEMPRE') OR ("syncOption" IN ('ESTOQUE', 'ESTQOUE') AND COALESCE("stock", 0) > 0))
        AND (${category}::text IS NULL OR "category" = ${category})
        AND (${parsed.minPrice}::double precision IS NULL OR "price" >= ${parsed.minPrice})
        AND (${parsed.maxPrice}::double precision IS NULL OR "price" <= ${parsed.maxPrice})
        AND (${mercadologicalFilters?.classification01 || null}::text IS NULL OR "classification01" ILIKE '%' || ${mercadologicalFilters?.classification01 || null} || '%')
        AND (${mercadologicalFilters?.classification02 || null}::text IS NULL OR "classification02" ILIKE '%' || ${mercadologicalFilters?.classification02 || null} || '%')
        AND (${mercadologicalFilters?.classification03 || null}::text IS NULL OR "classification03" ILIKE '%' || ${mercadologicalFilters?.classification03 || null} || '%')
        AND (${mercadologicalFilters?.classification04 || null}::text IS NULL OR "classification04" ILIKE '%' || ${mercadologicalFilters?.classification04 || null} || '%')
        AND (
          "name" ~* ${regex}
          OR COALESCE("alternativeDescription", '') ~* ${regex}
          OR "ean" ILIKE ${`%${parsed.text}%`}
        )
        AND (
          ${excludes.length} = 0
          OR NOT EXISTS (
            SELECT 1
            FROM unnest(${excludes}::text[]) AS ex(pattern)
            WHERE "name" ~* ex.pattern OR COALESCE("alternativeDescription", '') ~* ex.pattern
          )
        )
    `

    const total = Number(totalRows[0]?.total || 0)
    return {
      data,
      page,
      limit,
      total,
      hasNextPage: page * limit < total,
    }
  }

  async suggest(query: string, limit = 6) {
    const safeLimit = Math.max(1, Math.min(10, limit))
    const normalizedQuery = this.normalizeFreeTextQuery(query)
    const suggestions = await this.productSearchService.suggest(normalizedQuery, safeLimit)

    if (suggestions.length > 0) {
      return { data: suggestions }
    }

    const fallback = await this.prisma.product.findMany({
      where: {
        active: true,
        syncOption: { not: 'NUNCA' },
        OR: [{ syncOption: 'SEMPRE' }, { AND: [{ syncOption: { in: ['ESTOQUE', 'ESTQOUE'] } }, { stock: { gt: 0 } }] }],
        AND: [
          {
            OR: [
              { name: { contains: normalizedQuery, mode: 'insensitive' } },
              { alternativeDescription: { contains: normalizedQuery, mode: 'insensitive' } },
            ],
          },
        ],
      },
      select: { name: true },
      orderBy: { name: 'asc' },
      take: safeLimit,
    })

    return { data: fallback.map((item) => item.name) }
  }

  async reindexSearch() {
    return this.productSearchService.reindexAll()
  }

  async getTopProductsAnalytics(limit = 5) {
    const safeLimit = Math.max(1, Math.min(20, limit))

    const grouped = await this.prisma.orderItem.groupBy({
      by: ['productId'],
      _sum: {
        quantity: true,
        subtotal: true,
      },
      _count: {
        _all: true,
      },
      orderBy: {
        _sum: {
          quantity: 'desc',
        },
      },
      take: safeLimit,
    })

    const productIds = grouped.map((item) => item.productId)
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, ean: true },
    })

    const productMap = new Map(products.map((product) => [product.id, product]))

    return grouped.map((item) => {
      const product = productMap.get(item.productId)
      return {
        productId: item.productId,
        name: product?.name || 'Produto removido',
        ean: product?.ean || '-',
        quantity: item._sum.quantity || 0,
        revenue: item._sum.subtotal || 0,
        orders: item._count._all,
      }
    })
  }

  /**
   * Giro de produto (16/10/2026): o que já vendeu, quanto e há quanto tempo
   * não vende -- decisão de o que empurrar ou tirar do mix. So conta item com
   * status PICKED (realmente separado e cobrado): PENDING ainda não saiu,
   * MISSING faltou, SUBSTITUTED foi trocado por outro produto (que tem seu
   * proprio OrderItem, contado à parte). Pedido CANCELLED/REFUNDED fora --
   * mesmo criterio do painel "Mais vendidos" da Visão geral
   * (dashboard-overview.service.ts), so que aqui e a lista inteira, nao so o
   * top 6, e com o filtro extra de status do item pra nao contar o que nao
   * foi de fato entregue.
   */
  async getTurnoverReport() {
    const items = await this.prisma.orderItem.findMany({
      where: { status: 'PICKED', order: { status: { notIn: ['CANCELLED', 'REFUNDED'] } } },
      select: {
        productId: true,
        quantity: true,
        subtotal: true,
        finalSubtotal: true,
        fulfilledQuantity: true,
        orderId: true,
        order: { select: { createdAt: true } },
      },
    })

    type Agg = { unitsSold: number; revenue: number; orderIds: Set<string>; lastSoldAt: Date; firstSoldAt: Date }
    const byProduct = new Map<string, Agg>()
    for (const item of items) {
      const units = Number(item.fulfilledQuantity ?? item.quantity ?? 0)
      const revenue = Number(item.finalSubtotal ?? item.subtotal ?? 0)
      const at = item.order.createdAt
      const entry = byProduct.get(item.productId) ?? { unitsSold: 0, revenue: 0, orderIds: new Set<string>(), lastSoldAt: at, firstSoldAt: at }
      entry.unitsSold += units
      entry.revenue += revenue
      entry.orderIds.add(item.orderId)
      if (at > entry.lastSoldAt) entry.lastSoldAt = at
      if (at < entry.firstSoldAt) entry.firstSoldAt = at
      byProduct.set(item.productId, entry)
    }

    const productIds = [...byProduct.keys()]
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, titleMask: true, ean: true, erpProductId: true, category: true, active: true, syncOption: true, stock: true },
    })
    const byId = new Map(products.map((p) => [p.id, p]))

    const sellableCount = await this.prisma.product.count({ where: { active: true, syncOption: { not: 'NUNCA' } } })

    const data = productIds.map((id) => {
      const p = byId.get(id)
      const e = byProduct.get(id)!
      return {
        productId: id,
        name: p?.titleMask || p?.name || '(produto removido do catálogo)',
        ean: p?.ean ?? null,
        erpProductId: p?.erpProductId ?? null,
        category: p?.category ?? null,
        unitsSold: Math.round(e.unitsSold * 1000) / 1000,
        ordersCount: e.orderIds.size,
        revenue: Math.round(e.revenue * 100) / 100,
        lastSoldAt: e.lastSoldAt,
        onSite: p ? isProductSellable(p) : false,
      }
    })

    return { data, soldProductsCount: data.length, sellableCatalogCount: sellableCount }
  }

  async getAvailabilityMetrics(): Promise<ProductAvailabilityMetrics> {
    const mappedEans = await this.prisma.productCategoryMapping.findMany({ select: { ean: true } })
    const [totalActive, outOfStock, lowStockProducts, alwaysEnabledWithZeroStock, inactiveWithStock, uncategorizedProducts] =
      await Promise.all([
        this.prisma.product.count({
          where: { active: true },
        }),
        this.prisma.product.count({
          where: {
            active: true,
            OR: [{ stock: null }, { stock: { lte: 0 } }],
          },
        }),
        this.prisma.product.count({
          where: {
            active: true,
            syncOption: 'ESTOQUE',
            stock: { gte: 1, lt: 5 },
          },
        }),
        this.prisma.product.count({
          where: {
            active: true,
            syncOption: 'SEMPRE',
            OR: [{ stock: null }, { stock: { lte: 0 } }],
          },
        }),
        this.prisma.product.count({
          where: {
            active: false,
            stock: { gt: 0 },
          },
        }),
        this.prisma.product.count({
          where: { active: true, ean: { notIn: mappedEans.map((m) => m.ean) } },
        }),
      ])

    return {
      totalActive,
      outOfStock,
      lowStockProducts,
      alwaysEnabledWithZeroStock,
      inactiveWithStock,
      uncategorizedProducts,
    }
  }

  async findOne(id: string, context?: Partial<ProductTenantContext>) {
    // URL limpa do storefront (/p/<nome>-<erpProductId>) resolve pelo codigo
    // do ERP, que e estavel; o id interno (cuid) sempre comeca com letra, entao
    // "so digitos" nunca colide com ele. Links antigos /produto/<cuid> seguem.
    const where = /^\d+$/.test(id) ? { erpProductId: Number(id) } : { id }
    const product = await this.prisma.product.findFirst({
      where: { ...where, ...tenantStoreWhere(context) },
    })

    if (!product) return null
    return this.toCustomerFacingProduct(product)
  }

  private assertValidManualFraction(dto: { manualIsFractional?: boolean | null; manualFractionStep?: number | null }) {
    if (dto.manualIsFractional && (!dto.manualFractionStep || dto.manualFractionStep <= 0)) {
      throw new BadRequestException('Informe o fracionamento minimo (kg) para marcar o produto como vendido por peso.')
    }
  }

  async create(createProductDto: CreateProductDto, context?: Partial<ProductTenantContext>) {
    this.assertValidManualFraction(createProductDto)
    const product = await this.prisma.product.create({
      data: {
        ...createProductDto,
        ...tenantStoreWhere(context),
        category: this.normalizeCategory(createProductDto.category) || 'NAO_CLASSIFICADO',
      },
    })

    await this.ensureProductMasterFromLegacyProduct(product)
    await this.productSearchService.indexProductById(product.id)
    return product
  }

  async update(id: string, updateProductDto: UpdateProductDto, context?: Partial<ProductTenantContext>) {
    const normalizedCategory =
      updateProductDto.category !== undefined
        ? this.normalizeCategory(updateProductDto.category) || 'NAO_CLASSIFICADO'
        : undefined

    const updateData: UpdateProductDto = {
      ...updateProductDto,
      ...(normalizedCategory !== undefined ? { category: normalizedCategory } : {}),
    }

    this.assertValidManualFraction(updateData)

    const scopedWhere = tenantStoreWhere(context)
    if (Object.keys(scopedWhere).length > 0) {
      const existing = await this.prisma.product.findFirst({ where: { id, ...scopedWhere }, select: { id: true } })
      if (!existing) throw new NotFoundException('Produto nao encontrado para o tenant/loja atual')
    }

    const product = await this.prisma.product.update({
      where: { id },
      data: updateData,
    })

    await this.auditLogService.log({
      action: 'UPDATE_PRODUCT',
      entity: 'PRODUCT',
      entityId: product.id,
      changes: updateData as Record<string, unknown>,
    })

    await this.productSearchService.indexProductById(product.id)
    await this.ensureProductMasterFromLegacyProduct(product)

    return product
  }

  async addMedia(
    productId: string,
    data: { type: string; url: string; alt?: string; sortOrder?: number; isPrimary?: boolean },
    context?: Partial<ProductTenantContext>,
  ) {
    const productMaster = await this.resolveProductMaster(productId, context)
    const type = String(data.type || 'IMAGE').trim().toUpperCase()
    if (!data.url || !String(data.url).trim()) {
      throw new BadRequestException('URL da midia e obrigatoria.')
    }

    if (data.isPrimary && type === 'IMAGE') {
      await this.prisma.productMedia.updateMany({
        where: { productId: productMaster.id, type: 'IMAGE', status: 'ACTIVE' },
        data: { isPrimary: false },
      })
    }

    return this.prisma.productMedia.create({
      data: {
        productId: productMaster.id,
        type,
        url: String(data.url).trim(),
        alt: data.alt || productMaster.name,
        sortOrder: data.sortOrder ?? 0,
        isPrimary: Boolean(data.isPrimary),
      },
    })
  }

  async createSubstitute(
    productId: string,
    data: { substituteId: string; priority?: number; rule?: string },
    context?: Partial<ProductTenantContext>,
  ) {
    if (!data.substituteId) {
      throw new BadRequestException('substituteId e obrigatorio.')
    }
    if (data.substituteId === productId) {
      throw new BadRequestException('Produto nao pode ser substituto dele mesmo.')
    }

    const productMaster = await this.resolveProductMaster(productId, context)
    const substitute = await this.resolveProductMaster(data.substituteId, context)
    await this.assertSubstituteAvailable(substitute)

    return this.prisma.productSubstitution.upsert({
      where: {
        productId_substituteId: {
          productId: productMaster.id,
          substituteId: substitute.id,
        },
      },
      create: {
        productId: productMaster.id,
        substituteId: substitute.id,
        priority: data.priority ?? 0,
        rule: data.rule || 'MANUAL',
      },
      update: {
        priority: data.priority ?? 0,
        rule: data.rule || 'MANUAL',
        status: 'ACTIVE',
      },
      include: {
        substitute: {
          include: { media: true, attributes: true, brand: true },
        },
      },
    })
  }

  async getSubstitutes(productId: string, context?: Partial<ProductTenantContext>) {
    const productMaster = await this.resolveProductMaster(productId, context)
    const rows = await this.prisma.productSubstitution.findMany({
      where: { productId: productMaster.id, status: 'ACTIVE' },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
      include: {
        substitute: {
          include: { media: true, attributes: true, brand: true },
        },
      },
    })

    const legacyIds = rows.map((row) => row.substitute.legacyProductId).filter((id): id is string => Boolean(id))
    const legacyProducts = legacyIds.length
      ? await this.prisma.product.findMany({
          where: { id: { in: legacyIds } },
          select: {
            id: true,
            price: true,
            promotionalPrice: true,
            stock: true,
            active: true,
            syncOption: true,
            unit: true,
          },
        })
      : []
    const legacyById = new Map(legacyProducts.map((product) => [product.id, product]))

    return {
      productId: productMaster.id,
      legacyProductId: productMaster.legacyProductId,
      data: rows.map((row) => ({
        priority: row.priority,
        rule: row.rule,
        substitute: {
          ...row.substitute,
          legacy: row.substitute.legacyProductId ? legacyById.get(row.substitute.legacyProductId) || null : null,
        },
      })),
    }
  }

  async remove(id: string, adminId?: string) {
    // "Excluir" apenas escondia (e o sync reativava). Agora e ocultar de verdade.
    return this.updateSiteSettings(id, { visibility: 'OCULTO' }, adminId)
  }

  private lastRecentSync: { at: string; received: number } | null = null

  /** Ultima conferencia de alteracoes (sync de hora em hora); some no restart. */
  getLastRecentSync() {
    return this.lastRecentSync
  }

  /**
   * Ajustes do site feitos no admin (29/09/2026): ocultar / sempre a venda,
   * categoria e nome no site. Tudo o que vem do ERP (preco, estoque, cadastro)
   * continua sendo do ERP; isto so decide como o produto aparece aqui.
   */
  async updateSiteSettings(
    id: string,
    dto: {
      visibility?: 'ERP' | 'OCULTO' | 'SEMPRE'
      visibilityUntil?: string | null
      categoryId?: string | null
      displayName?: string | null
      saleWeekdays?: number[]
      wineProfile?: unknown
    },
    adminId?: string,
  ) {
    const product = await this.prisma.product.findUnique({ where: { id } })
    if (!product) throw new NotFoundException('Produto nao encontrado.')
    const data: Prisma.ProductUpdateInput = {}

    if (dto.visibility !== undefined) {
      if (!['ERP', 'OCULTO', 'SEMPRE'].includes(dto.visibility)) throw new BadRequestException('Visibilidade invalida.')
      const siteVisibility = dto.visibility === 'ERP' ? null : dto.visibility
      // Prazo ("Ocultar até") so faz sentido junto de OCULTO -- nos outros casos
      // zera, senao um "Ocultar até dia X" antigo reaparece se o lojista
      // escolher OCULTO de novo depois sem querer prazo.
      let siteVisibilityUntil: Date | null = null
      if (dto.visibilityUntil) {
        if (siteVisibility !== 'OCULTO') throw new BadRequestException('O prazo só vale com visibilidade "Ocultar".')
        const until = new Date(dto.visibilityUntil)
        if (Number.isNaN(until.getTime()) || until <= new Date()) throw new BadRequestException('Prazo invalido: precisa ser uma data futura.')
        siteVisibilityUntil = until
      }
      const effective = applySiteVisibility(
        { active: product.erpActive, syncOption: product.erpSyncOption || product.syncOption },
        siteVisibility,
      )
      Object.assign(data, { siteVisibility, siteVisibilityUntil, active: effective.active, syncOption: effective.syncOption })
    }

    if (dto.categoryId !== undefined) {
      if (dto.categoryId) {
        const category = await this.prisma.category.findFirst({ where: { id: dto.categoryId, parentId: null }, select: { id: true, name: true } })
        if (!category) throw new BadRequestException('Categoria invalida.')
        const newCategoryCode = this.normalizeCategory(category.name)
        // AEF-062: categoria manual tambem decide o flag de idade na hora,
        // nao so no proximo sync.
        const ageFlags = buildCategoryAgeVerificationFlags(
          await this.prisma.category.findMany({ select: { id: true, name: true, parentId: true, requiresAgeVerification: true } }),
        )
        Object.assign(data, {
          categoryOverrideId: category.id,
          category: newCategoryCode,
          requiresAgeVerification: productRequiresAgeVerification({ category: newCategoryCode, classification03: product.classification03 }, ageFlags),
        })
        await this.prisma.productCategoryMapping.upsert({
          where: { ean: product.ean },
          update: { categoryId: category.id, subCategoryId: null, source: 'admin' },
          create: { ean: product.ean, categoryId: category.id, source: 'admin' },
        })
      } else {
        // Volta a seguir o ERP: o proximo sync completo regrava a categoria.
        Object.assign(data, { categoryOverrideId: null })
        await this.prisma.productCategoryMapping.updateMany({ where: { ean: product.ean, source: 'admin' }, data: { source: 'antenor_api' } })
      }
    }

    if (dto.displayName !== undefined) {
      Object.assign(data, { titleMask: String(dto.displayName || '').trim() || null })
    }

    if (dto.saleWeekdays !== undefined) {
      if (!Array.isArray(dto.saleWeekdays)) throw new BadRequestException('Dias de venda invalidos.')
      Object.assign(data, { saleWeekdays: normalizeSaleWeekdays(dto.saleWeekdays) })
    }

    if (dto.wineProfile !== undefined) {
      const profile = sanitizeWineProfile(dto.wineProfile)
      Object.assign(data, { wineProfile: profile ?? Prisma.DbNull })
    }

    const updated = await this.prisma.product.update({ where: { id }, data })
    await this.auditLogService.log({ action: 'PRODUCT_SITE_SETTINGS', entity: 'PRODUCT', entityId: id, adminId, changes: dto })
    await this.productSearchService.indexProductById(id)
    return updated
  }

  /**
   * Produtos que o admin fez voltar ao site (rota duravel da API, v1.37.0), por
   * cdProduto. A fonte da verdade e a API; aqui so se le, com cache curto. Se a API
   * nao responder, devolve vazio: a tela do catalogo nao pode cair por causa disso.
   */
  private async returnedToSiteMap() {
    try {
      const list = await cached('products:voltar-ao-site', 30_000, () => this.antenorApiService.listarVoltarAoSite())
      return new Map(list.map((i) => [i.cdProduto, i]))
    } catch (error) {
      this.logger.warn(`Nao foi possivel ler a lista de "voltar ao site" da AntenorApi (${(error as Error).message})`)
      return new Map<number, { cdProduto: number; ate: string; usuario?: string; motivo?: string }>()
    }
  }

  /**
   * "Voltar para o site" (02/12/2026): produto que o mostruario da API tirou por giro
   * lento, mas que a loja ainda tem. A API fixa o produto por `days` dias (vale como
   * ESTOQUE: so aparece com saldo no ERP) e o sync traz preco e saldo ao vivo; nao
   * mexemos no cadastro local, entao nao ha preco velho.
   */
  async returnToSite(id: string, days: number | undefined, admin: { id?: string; name?: string; email?: string }) {
    const period = days ?? 30
    if (!(RETURN_TO_SITE_DAYS as readonly number[]).includes(period)) {
      throw new BadRequestException(`Prazo invalido: escolha ${RETURN_TO_SITE_DAYS.join(', ')} dias.`)
    }
    const product = await this.prisma.product.findUnique({ where: { id }, select: { id: true, name: true, erpProductId: true } })
    if (!product) throw new NotFoundException('Produto nao encontrado.')
    if (!product.erpProductId) throw new BadRequestException('Este produto nao tem codigo no ERP, entao nao da para trazer de volta pela API.')

    const usuario = admin.name || admin.email || admin.id || 'admin'
    let result: Awaited<ReturnType<AntenorApiService['voltarAoSite']>>
    try {
      result = await this.antenorApiService.voltarAoSite({
        cdProduto: product.erpProductId,
        usuario,
        ate: brtDatePlus(period),
        motivo: 'Voltar para o site (admin)',
      })
    } catch (error) {
      const motivo = motivoDaRecusa(error)
      if (motivo) throw new BadRequestException(motivo)
      this.logger.error(`Falha ao chamar voltar-ao-site da AntenorApi para o produto ${product.erpProductId}`, (error as Error).stack)
      throw new BadRequestException('A API da loja nao respondeu. Tente de novo em alguns minutos.')
    }
    invalidateCached('products:voltar-ao-site')
    await this.auditLogService.log({
      action: 'PRODUCT_RETURN_TO_SITE',
      entity: 'PRODUCT',
      entityId: id,
      adminId: admin.id,
      changes: { days: period, until: result.ate, estoqueERP: result.estoqueERP ?? null },
    })
    // O produto entra no /alterados na hora; puxa agora em vez de esperar o sync de hora em hora.
    // Em segundo plano: se falhar ou ja houver sync em curso, o proximo horario resolve.
    void this.syncRecentFromERP(2).catch((e) => this.logger.warn(`Sync apos voltar-ao-site falhou (${(e as Error).message})`))
    return {
      ok: true,
      until: result.ate,
      backToNormalOn: dayAfter(result.ate),
      stockInErp: result.estoqueERP ?? null,
      onSiteNow: result.noSiteAgora ?? null,
    }
  }

  async undoReturnToSite(id: string, admin: { id?: string }) {
    const product = await this.prisma.product.findUnique({ where: { id }, select: { id: true, erpProductId: true } })
    if (!product) throw new NotFoundException('Produto nao encontrado.')
    if (!product.erpProductId) throw new BadRequestException('Este produto nao tem codigo no ERP.')
    try {
      await this.antenorApiService.desfazerVoltarAoSite(product.erpProductId)
    } catch (error) {
      // 404 NAO_ESTA_NO_SITE_PELA_LOJA: ja nao estava forcado (venceu ou outro admin desfez).
      const status = (error as { response?: { status?: number } })?.response?.status
      if (status !== 404) {
        const motivo = motivoDaRecusa(error)
        if (motivo) throw new BadRequestException(motivo)
        this.logger.error(`Falha ao desfazer voltar-ao-site da AntenorApi para o produto ${product.erpProductId}`, (error as Error).stack)
        throw new BadRequestException('A API da loja nao respondeu. Tente de novo em alguns minutos.')
      }
    }
    invalidateCached('products:voltar-ao-site')
    await this.auditLogService.log({ action: 'PRODUCT_RETURN_TO_SITE_UNDO', entity: 'PRODUCT', entityId: id, adminId: admin.id, changes: {} })
    void this.syncRecentFromERP(2).catch((e) => this.logger.warn(`Sync apos desfazer voltar-ao-site falhou (${(e as Error).message})`))
    return { ok: true }
  }

  /**
   * "Ocultar até" (16/10/2026): reverte sozinho os produtos cujo prazo venceu,
   * sem depender do sync do ERP (incremental só olha produto que o ERP mudou
   * -- um produto so escondido por aqui pode nunca aparecer nele; o completo
   * roda 4x/dia, tarde demais pra um prazo pensado em horas). Chamado por
   * `ProductVisibilityScheduler` a cada 15 min.
   */
  async expireHiddenUntil() {
    const expired = await this.prisma.product.findMany({
      where: { siteVisibility: 'OCULTO', siteVisibilityUntil: { lte: new Date() } },
      select: { id: true, erpActive: true, erpSyncOption: true, syncOption: true },
    })
    for (const p of expired) {
      const effective = applySiteVisibility({ active: p.erpActive, syncOption: p.erpSyncOption || p.syncOption }, null)
      await this.prisma.product.update({
        where: { id: p.id },
        data: { siteVisibility: null, siteVisibilityUntil: null, active: effective.active, syncOption: effective.syncOption },
      })
      await this.productSearchService.indexProductById(p.id)
    }
    return { reverted: expired.length }
  }

  /**
   * Catalogo do admin (29/09/2026): cada produto com a situacao no site e o
   * motivo quando esta fora, contagem por aba e o ultimo sync. Com `id`, so
   * aquele produto, em qualquer situacao (aberto a partir do pedido).
   */
  async catalogAdmin(q: { tab?: string; search?: string; category?: string; page?: number; limit?: number; id?: string }) {
    const limit = Math.max(1, Math.min(20000, q.limit || 50))
    const page = Math.max(1, q.page || 1)
    const withPhoto = eansWithPhoto()

    const [mappings, categories] = await Promise.all([
      this.prisma.productCategoryMapping.findMany({ select: { ean: true, categoryId: true } }),
      this.prisma.category.findMany({ where: { parentId: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ])
    const categoryByEan = new Map(mappings.map((m) => [m.ean, m.categoryId]))
    const categoryName = new Map(categories.map((c) => [c.id, c.name]))

    // Vendaveis (poucos milhares): daqui saem "no site", "sem foto" e "sem categoria".
    const sellable = (
      await this.prisma.product.findMany({
        where: { active: true, syncOption: { not: 'NUNCA' } },
        select: { id: true, ean: true, active: true, syncOption: true, stock: true, price: true, promotionalPrice: true, promotionalPriceValidUntil: true },
      })
    ).filter((p) => isProductSellable(p))
    const uncategorized = sellable.filter((p) => !categoryByEan.has(p.ean)).map((p) => p.id)
    const onSite = sellable.filter((p) => categoryByEan.has(p.ean))
    const now = Date.now()
    const isPromo = (p: { price: number; promotionalPrice: number | null; promotionalPriceValidUntil: Date | null }) =>
      p.promotionalPrice != null && p.promotionalPrice > 0 && p.promotionalPrice < p.price &&
      (!p.promotionalPriceValidUntil || p.promotionalPriceValidUntil.getTime() >= now)
    const ids = {
      site: onSite.map((p) => p.id),
      noPhoto: onSite.filter((p) => !withPhoto.has(p.ean)).map((p) => p.id),
      promo: onSite.filter(isPromo).map((p) => p.id),
    }
    const offSiteWhere: Prisma.ProductWhereInput = { erpActive: true, id: { notIn: ids.site } }
    const adjustedWhere: Prisma.ProductWhereInput = {
      OR: [{ siteVisibility: { not: null } }, { categoryOverrideId: { not: null } }, { titleMask: { not: null } }],
    }
    const tabWhere: Record<string, Prisma.ProductWhereInput> = {
      site: { id: { in: ids.site } },
      noPhoto: { id: { in: ids.noPhoto } },
      promo: { id: { in: ids.promo } },
      offSite: offSiteWhere,
      adjusted: adjustedWhere,
      inactive: { erpActive: false },
      all: {},
    }
    const tab = q.id ? 'all' : q.tab && tabWhere[q.tab] ? q.tab : 'site'

    const and: Prisma.ProductWhereInput[] = [tabWhere[tab]]
    if (q.id) and.push({ id: q.id })
    const tokens = (q.search || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    for (const token of tokens) {
      const byText = await productIdsMatchingText(this.prisma, token)
      and.push({
        OR: [
          { id: { in: byText } },
          { ean: { contains: token } },
          { secondaryEans: { has: token } },
          ...(/^\d+$/.test(token) && token.length <= 9 ? [{ erpProductId: Number(token) }] : []),
        ],
      })
    }
    if (q.category) {
      and.push({ ean: { in: mappings.filter((m) => m.categoryId === q.category).map((m) => m.ean) } })
    }
    const where: Prisma.ProductWhereInput = { AND: and }

    // Com busca: relevancia (codigo exato > nome comecando com o termo > no site > nome).
    let pageIds: string[] | null = null
    if (tokens.length) {
      const fold = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
      const term = fold(q.search!.trim())
      const onSiteSet = new Set(ids.site)
      const cands = await this.prisma.product.findMany({ where, take: 2000, select: { id: true, name: true, titleMask: true, ean: true, erpProductId: true, secondaryEans: true } })
      const score = (c: (typeof cands)[number]) => {
        const name = fold(c.titleMask || c.name)
        if (String(c.erpProductId) === term || c.ean === term || c.secondaryEans.includes(term)) return 0
        if (name.startsWith(term)) return onSiteSet.has(c.id) ? 1 : 2
        return onSiteSet.has(c.id) ? 3 : 4
      }
      pageIds = cands
        .map((c) => ({ id: c.id, s: score(c), n: fold(c.titleMask || c.name) }))
        .sort((x, y) => x.s - y.s || x.n.localeCompare(y.n))
        .slice((page - 1) * limit, page * limit)
        .map((c) => c.id)
    }

    const [rows, total, counts, lastFull] = await Promise.all([
      this.prisma.product.findMany({
        where: pageIds ? { id: { in: pageIds } } : where,
        orderBy: [{ name: 'asc' }],
        ...(pageIds ? {} : { skip: (page - 1) * limit, take: limit }),
        select: {
          id: true, ean: true, erpProductId: true, secondaryEans: true, name: true, titleMask: true, erpDescription: true, pdvDescription: true,
          price: true, promotionalPrice: true, promotionalPriceValidUntil: true, stock: true, unit: true,
          active: true, erpActive: true, syncOption: true, erpSyncOption: true, siteVisibility: true, siteVisibilityUntil: true, categoryOverrideId: true, updatedAt: true, saleWeekdays: true, erpMissingSince: true, wineProfile: true,
          alternativeDescription: true, isFractional: true, fractionStep: true, manualIsFractional: true, manualFractionStep: true, badges: true, videoUrl: true,
          ecommerceCategory: true, classification01: true, classification02: true, classification03: true, classification04: true,
        },
      }),
      this.prisma.product.count({ where }),
      Promise.all(['offSite', 'adjusted', 'inactive', 'all'].map((k) => this.prisma.product.count({ where: tabWhere[k] }))),
      this.prisma.auditLog.findFirst({ where: { action: 'SYNC_PRODUCTS' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, changes: true } }),
    ])

    if (pageIds) {
      const order = new Map(pageIds.map((id, i) => [id, i]))
      rows.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0))
    }
    const uncategorizedSet = new Set(uncategorized)
    const returnedMap = await this.returnedToSiteMap()
    const data = rows.map((p) => {
      const categoryId = categoryByEan.get(p.ean) || null
      const erpSync = p.erpSyncOption || p.syncOption
      let status: string
      let reason: string | null = null
      if (!p.erpActive) {
        status = 'INACTIVE'
        // Ativo no ERP mas fora do catalogo que a API manda (sem mix e sem venda
        // recente no caixa) nao e "inativo no ERP": o lojista ia procurar o
        // problema no cadastro errado (pizzas com assadeira, 03/10/2026).
        reason = p.erpMissingSince
          ? `Fora do catálogo da API desde ${p.erpMissingSince.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}`
          : 'Inativo no ERP'
      } else if (p.siteVisibility === 'OCULTO') {
        status = 'HIDDEN'
        reason = p.siteVisibilityUntil
          ? `Oculto por você até ${p.siteVisibilityUntil.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}`
          : 'Oculto por você'
      } else if (p.syncOption === 'NUNCA') {
        status = 'OFF'
        // Desde 03/10/2026 o cadastro inteiro do ERP esta em "Estoque" (ORD-043):
        // quem marca "Nunca" e o calculo automatico da API (Mostruario), para
        // item sem venda recente. "Marcado no ERP" mandava procurar no lugar errado.
        reason = 'Tirado pela API: sem venda recente'
      } else if (!isProductSellable(p)) {
        status = 'OFF'
        reason = erpSync === 'SEMPRE' ? 'Sem estoque (sem venda recente no PDV)' : 'Sem estoque'
      } else if (uncategorizedSet.has(p.id) || !categoryId) {
        status = 'OFF'
        reason = 'Sem categoria no site'
      } else {
        status = 'ON'
      }
      // "Voltar para o site": forcado agora pela API (ate quando) ou elegivel ao botao. O botao so
      // vale onde a API tirou o produto por giro lento: ausente do feed (erpMissingSince) ou
      // marcado NUNCA pelo mostruario. Inativo no ERP, oculto por voce e "sem estoque" ficam de fora.
      const forced = p.erpProductId != null ? returnedMap.get(p.erpProductId) : undefined
      const canReturnToSite =
        !forced &&
        p.erpProductId != null &&
        ((status === 'INACTIVE' && p.erpMissingSince != null) || (status === 'OFF' && p.syncOption === 'NUNCA'))
      return {
        ...p,
        returnedToSite: forced ? { until: forced.ate, backToNormalOn: dayAfter(forced.ate), by: forced.usuario ?? null } : null,
        canReturnToSite,
        displayName: p.titleMask || p.name,
        hasPhoto: withPhoto.has(p.ean),
        photoVersion: withPhoto.has(p.ean) ? photoVersion(p.ean) : null,
        categoryId,
        categoryName: categoryId ? categoryName.get(categoryId) || null : null,
        onPromo: status === 'ON' && isPromo(p),
        status,
        reason,
      }
    })

    let lastFullSync: Record<string, unknown> | null = null
    if (lastFull) {
      try {
        lastFullSync = { at: lastFull.createdAt, ...(JSON.parse(lastFull.changes || '{}') as Record<string, unknown>) }
      } catch {
        lastFullSync = { at: lastFull.createdAt }
      }
    }

    return {
      data,
      total,
      page,
      limit,
      tab,
      counts: {
        site: ids.site.length,
        noPhoto: ids.noPhoto.length,
        promo: ids.promo.length,
        offSite: counts[0],
        adjusted: counts[1],
        inactive: counts[2],
        all: counts[3],
      },
      categories,
      sync: { lastFull: lastFullSync, lastRecent: this.lastRecentSync, job: this.syncJob },
    }
  }

  // Dispara o sync completo em background e retorna na hora -- o sync
  // sincrono (via HTTP request/response) e o que estourava timeout 504 do
  // Nginx no botao "Sincronizar Solidcom" do admin (o catalogo inteiro leva
  // ~190s, ver docs/solidcom-api.md). O admin faz polling em
  // getSyncStatus() pra saber quando terminou.
  startSyncInBackground(): { started: boolean; alreadyRunning: boolean } {
    if (this.syncJob.running) {
      return { started: false, alreadyRunning: true }
    }

    this.syncJob = { running: true, startedAt: new Date(), finishedAt: null, lastResult: null, lastError: null }

    this.syncFromERP()
      .then((result) => {
        this.syncJob = { ...this.syncJob, running: false, finishedAt: new Date(), lastResult: result }
      })
      .catch((error) => {
        this.logger.error('Falha no sync manual em background:', error instanceof Error ? error.stack : String(error))
        this.syncJob = {
          ...this.syncJob,
          running: false,
          finishedAt: new Date(),
          lastError: error instanceof Error ? error.message : String(error),
        }
      })

    return { started: true, alreadyRunning: false }
  }

  getSyncStatus() {
    return this.syncJob
  }

  /**
   * Fonte do catalogo (JON-17, cutover Solidcom -> AntenorApi): AntenorApi
   * tem prioridade quando ligada -- e a substituta, nao um fallback. Os dois
   * modulos podem ficar habilitados ao mesmo tempo durante a migracao
   * (Solidcom seguindo pra pedido/cancelamento ate tudo migrar), sem os dois
   * disputarem o catalogo.
   */
  private async resolveCatalogSource(): Promise<'antenorapi' | 'solidcom' | null> {
    if (await this.integrationModules.isEnabled('antenorapi')) return 'antenorapi'
    if (await this.integrationModules.isEnabled('solidcom')) return 'solidcom'
    return null
  }

  async syncFromERP() {
    if (this.erpSyncRunning) {
      return {
        success: true,
        skipped: true,
        busy: true,
        reason: 'Sync do ERP ja em andamento (outra chamada em voo).',
        products: 0,
        synced: 0,
        errors: 0,
        taxonomy: null,
        data: [],
      }
    }
    this.erpSyncRunning = true
    try {
      return await this.syncFromERPUnclaimed()
    } finally {
      this.erpSyncRunning = false
    }
  }

  private async syncFromERPUnclaimed() {
    const source = await this.resolveCatalogSource()
    if (!source) {
      return {
        success: true,
        skipped: true,
        reason: 'Nenhum conector de ERP habilitado (Solidcom ou AntenorApi)',
        products: 0,
        synced: 0,
        errors: 0,
        taxonomy: null,
        data: [],
      }
    }

    const syncResult =
      source === 'antenorapi'
        ? await this.antenorApiService.syncProducts()
        : await this.solidcomERPService.syncProducts()
    const { synced, errors, errorItems, indexedIds } = await this.applyErpProducts(syncResult.data, { releaseReassignedEans: true })

    // O catalogo em massa do Solidcom nao carrega promocao viva; sem esta
    // passada, promocao que saiu do ar no PDV ficaria eterna na vitrine. A
    // AntenorApi nao tem esse problema -- VL_PRODUTO ja vem resolvido pra
    // promocao ativa em CADA produto, a cada sync, sem precisar reconferir.
    const promotions = source === 'solidcom' ? await this.reconcilePromotions() : { confirmed: 0, cleared: 0, unreachable: 0, clearedItems: [] }

    const taxonomy = await this.syncTaxonomyFromProducts()

    // 22/09/2026: applyErpProducts so faz upsert -- produto que sumiu da
    // resposta do ERP (mix removido, produto descontinuado) ficava ativo
    // pra sempre. So roda no sync COMPLETO (aqui, nunca no incremental, que
    // manda so as mudancas e deactivaria o catalogo inteiro por engano).
    const deactivation = await this.deactivateMissingFromErp(syncResult.data)

    // 23/09/2026: TipoIntegracao=SEMPRE gravado direto no cadastro do ERP
    // (fora do Motor de Presenca Real) nunca e revalidado -- 178 produtos
    // (bacalhau importado, fondue, panetone/tender de fim de ano) ficavam
    // "sempre vendaveis" com estoque zero/negativo sem NENHUMA venda real
    // recente, mesmo apos a AntenorApi prometer ter limpo isso. Nao da mais
    // pra confiar so na promessa deles -- aqui cruzamos com a propria lista
    // de "salvos" do motor (quem tem venda real comprovada) e rebaixamos
    // pra ESTOQUE (que ja esconde produto sem saldo) quem nao aparece la.
    const semprePresenceCheck =
      source === 'antenorapi' ? await this.downgradeUnvalidatedSempre() : { downgraded: 0, skipped: true, reason: 'fonte nao e antenorapi' }

    const result = {
      success: true,
      products: syncResult.data.length,
      synced,
      errors,
      errorItems,
      taxonomy,
      promotions,
      deactivation,
      semprePresenceCheck,
      data: syncResult.data.slice(0, 20),
    }

    await this.auditLogService.log({
      action: 'SYNC_PRODUCTS',
      entity: 'INTEGRATION_SOLIDCOM',
      entityId: 'products',
      changes: {
        products: result.products,
        synced: result.synced,
        errors: result.errors,
        deactivated: deactivation.deactivated,
        semprePresenceDowngraded: semprePresenceCheck.downgraded,
        at: new Date().toISOString(),
      },
    })

    await this.productSearchService.indexProductsByIds(indexedIds)

    return result
  }

  // Syncs completos rodam 4x/dia (ver ERP_SYNC_CRON, ~4-8h de intervalo) --
  // 10h de ausencia continua cobre pelo menos 1 sync completo alem daquele
  // que marcou a ausencia, tempo suficiente pra uma resposta parcial/erro
  // pontual da integracao se autocorrigir sem consequencia nenhuma, mas
  // curto o bastante pra nao deixar produto morto no ar por dias.
  private static readonly ERP_MISSING_MIN_HOURS_BEFORE_DEACTIVATE = 10

  /**
   * Marca/desmarca produto ausente da resposta do sync COMPLETO e desativa
   * quem ja acumulou ausencia suficiente. Substitui um limite de percentual
   * (abortava sync legitimo de limpeza de mix grande, ex.: 75% do catalogo
   * numa correcao real da AntenorApi em 22/09/2026) por persistencia ao
   * longo de varios syncs -- nenhum produto e desativado na primeira vez
   * que some, entao um erro isolado de rede/API nunca tem efeito sozinho.
   */
  private async deactivateMissingFromErp(items: ERPProduct[]) {
    const idsInFeed = new Set(
      items.map((item) => item.erpProductId).filter((id): id is number => id != null),
    )
    const eansInFeed = new Set(items.map((item) => String(item.ean || '').trim()).filter(Boolean))

    // 25/09/2026: produto SEM erpProductId tambem entra na avaliacao (casado
    // por EAN). Antes ficava de fora e 29 produtos ficticios do seed (EAN
    // 789100xx, "Picanha R$ 129,90", "Pao Frances R$ 0,90") ficaram a venda em
    // producao desde 12/08 sem existir no ERP.
    const currentlyActive = await this.prisma.product.findMany({
      where: { erpActive: true },
      select: { id: true, ean: true, secondaryEans: true, erpProductId: true, erpMissingSince: true },
    })

    const inFeed = (p: (typeof currentlyActive)[number]) =>
      p.erpProductId != null
        ? idsInFeed.has(p.erpProductId)
        : eansInFeed.has(p.ean) || (p.secondaryEans || []).some((e) => eansInFeed.has(e))
    const present = currentlyActive.filter(inFeed)
    const missing = currentlyActive.filter((p) => !inFeed(p))

    // Reapareceu no feed: zera a contagem de ausencia (autocura).
    const toClear = present.filter((p) => p.erpMissingSince != null).map((p) => p.id)
    if (toClear.length > 0) {
      await this.prisma.product.updateMany({ where: { id: { in: toClear } }, data: { erpMissingSince: null } })
    }

    const now = new Date()
    const minAgeMs = ProductsService.ERP_MISSING_MIN_HOURS_BEFORE_DEACTIVATE * 60 * 60 * 1000

    // Primeira vez que some: so marca a data, nao desativa ainda.
    const newlyMissing = missing.filter((p) => p.erpMissingSince == null)
    if (newlyMissing.length > 0) {
      await this.prisma.product.updateMany({
        where: { id: { in: newlyMissing.map((p) => p.id) } },
        data: { erpMissingSince: now },
      })
    }

    // Ja tinha marcacao de sync anterior E passou o tempo minimo: desativa.
    const readyToDeactivate = missing.filter(
      (p) => p.erpMissingSince != null && now.getTime() - p.erpMissingSince.getTime() >= minAgeMs,
    )

    if (readyToDeactivate.length === 0) {
      return {
        deactivated: 0,
        markedAsMissing: newlyMissing.length,
        pendingConfirmation: missing.length - newlyMissing.length,
        candidatesEvaluated: currentlyActive.length,
      }
    }

    await this.prisma.product.updateMany({
      where: { id: { in: readyToDeactivate.map((p) => p.id) } },
      data: { active: false, erpActive: false },
    })
    await this.productSearchService.indexProductsByIds(readyToDeactivate.map((p) => p.id))

    this.logger.log(
      `product_deactivation_aplicada count=${readyToDeactivate.length} ausentes_ha_mais_de=${ProductsService.ERP_MISSING_MIN_HOURS_BEFORE_DEACTIVATE}h de ${currentlyActive.length} ativos com erpProductId`,
    )

    return {
      deactivated: readyToDeactivate.length,
      markedAsMissing: newlyMissing.length,
      pendingConfirmation: missing.length - newlyMissing.length - readyToDeactivate.length,
      candidatesEvaluated: currentlyActive.length,
    }
  }

  /**
   * `syncOption=SEMPRE` gravado direto no cadastro do ERP (TipoIntegracao)
   * nunca passa pelo Motor de Presenca Real da AntenorApi quando ja veio
   * assim de origem -- so os itens que o MOTOR promove (estoque negativo +
   * venda real no PDV) aparecem em `/mostruario/produtos-salvos`. Achado em
   * 23/09/2026: 178 produtos (bacalhau importado, fondue, panetone/tender
   * de fim de ano) ficavam "sempre vendaveis" com estoque zero/negativo sem
   * NENHUMA venda recente -- a "muleta do estoque" que a AntenorApi disse
   * ter eliminado so cobria os itens que o motor decidia, nao o cadastro
   * cru. Cruza com a lista de salvos (quem tem venda real comprovada) e
   * rebaixa pra ESTOQUE (que ja esconde produto sem saldo, via
   * isProductSellable) quem nao aparece la -- nao apaga o SEMPRE gravado
   * pelo ERP, so para de confiar cegamente nele quando nao ha estoque.
   */
  private async downgradeUnvalidatedSempre() {
    const DEFAULT_FILIAL_ID = 1
    let salvos: unknown[]
    try {
      salvos = await this.antenorApiService.getMostruarioProdutosSalvos(DEFAULT_FILIAL_ID)
    } catch (error) {
      this.logger.warn(`sempre_presence_check_falhou: ${error instanceof Error ? error.message : 'erro desconhecido'}`)
      return { downgraded: 0, skipped: true, reason: 'endpoint de mostruario indisponivel' }
    }

    const validados = parseMostruarioSalvos(salvos)

    const candidatos = await this.prisma.product.findMany({
      where: { active: true, syncOption: 'SEMPRE', stock: { lte: 0 }, OR: [{ siteVisibility: null }, { siteVisibility: { not: 'SEMPRE' } }] },
      select: { id: true, erpProductId: true },
    })

    const paraRebaixar = candidatos.filter(
      (p) => !isSempreValidadoPeloMostruario(p.erpProductId, validados),
    )

    if (paraRebaixar.length === 0) {
      return { downgraded: 0, skipped: false, reason: null, candidatesEvaluated: candidatos.length }
    }

    await this.prisma.product.updateMany({
      where: { id: { in: paraRebaixar.map((p) => p.id) } },
      data: { syncOption: 'ESTOQUE' },
    })
    await this.productSearchService.indexProductsByIds(paraRebaixar.map((p) => p.id))

    this.logger.log(
      `sempre_presence_check_rebaixados count=${paraRebaixar.length} de ${candidatos.length} SEMPRE+estoque<=0 avaliados`,
    )

    return { downgraded: paraRebaixar.length, skipped: false, reason: null, candidatesEvaluated: candidatos.length }
  }

  /**
   * Grava no catalogo uma lista de produtos vinda do ERP.
   *
   * Compartilhado pelo sync completo (`syncFromERP`) e pelo incremental
   * (`syncRecentFromERP`) — os dois aplicam exatamente as mesmas regras de
   * categoria, upsert e indexacao; so muda de onde a lista veio.
   */
  /**
   * Escolhe o EAN principal de um grupo (mesmo id_produto): preferencia pro
   * primeiro EAN padrao de 13 digitos; se nenhum tiver 13, o mais longo/
   * especifico (PLU de balanca costuma ser curto, tipo "2650").
   */
  private pickMainEan(eans: string[]): string {
    const thirteenDigit = eans.find((e) => e.length === 13)
    if (thirteenDigit) return thirteenDigit
    return [...eans].sort((a, b) => b.length - a.length)[0]
  }

  // Foto e salva por EAN e o principal ja mudou (troca Solidcom -> AntenorApi):
  // 52 produtos ficaram "sem foto" com a foto no EAN secundario (Coca 2 L em
  // 2650.webp, 28/09/2026). So preenche o principal vazio; nunca sobrescreve.
  private adoptPhotoFromOtherEan(mainEan: string, eans: string[]) {
    const dir = join(process.cwd(), 'uploads', 'products')
    const target = join(dir, mainEan + '.webp')
    if (existsSync(target)) return
    const source = eans.map((e) => join(dir, e + '.webp')).find((p) => p !== target && existsSync(p))
    if (!source) return
    try {
      copyFileSync(source, target)
    } catch {
      // Sem foto nao quebra o sync.
    }
  }

  /** Agrupa as linhas do ERP por id_produto (fallback: por ean quando ausente). */
  private groupErpItemsByProduct(items: ERPProduct[]): ERPProduct[][] {
    const groups = new Map<string, ERPProduct[]>()
    for (const item of items) {
      const key = item.erpProductId != null ? `erp:${item.erpProductId}` : `ean:${item.ean}`
      const bucket = groups.get(key)
      if (bucket) bucket.push(item)
      else groups.set(key, [item])
    }
    return Array.from(groups.values())
  }

  private async applyErpProducts(items: ERPProduct[], options: { clearMissingPromotion?: boolean; releaseReassignedEans?: boolean } = {}) {
    const groups = this.groupErpItemsByProduct(items)
    // Dia da entrega de um pedido feito agora: oferta do ERP que ja acabou para
    // o site (fechamento do ultimo dia) nao volta pelo sync (02/10/2026).
    const promoDay = await promoDayFor(this.prisma)

    // Uma linha "representante" por grupo com o ean principal escolhido e os
    // demais EANs do mesmo id_produto em secondaryEans -- e o que vira 1
    // produto so no catalogo em vez de 1 por EAN cadastrado no ERP.
    const resolved = groups.map((group) => {
      const eans = Array.from(new Set(group.map((g) => String(g.ean || '').trim()).filter(Boolean)))
      const mainEan = this.pickMainEan(eans)
      const secondaryEans = eans.filter((e) => e !== mainEan)
      const representative = group.find((g) => g.ean === mainEan) ?? group[0]
      return { item: representative, mainEan, secondaryEans, erpProductId: representative.erpProductId ?? null, allEans: eans }
    })

    const allEans = resolved.flatMap((r) => r.allEans)
    const mappings = allEans.length
      ? await this.prisma.productCategoryMapping.findMany({
          where: { ean: { in: allEans } },
          select: {
            ean: true,
            categoryId: true,
            category: {
              select: { name: true },
            },
          },
        })
      : []

    const mappingByEan = new Map(
      mappings.map((item) => [item.ean, item]),
    )

    // 25/09/2026: a navegacao do storefront le product_category_mappings, nao
    // Product.category. Departamento da AntenorApi agora e a fonte da
    // categoria -- entao o sync regrava o mapping a partir dele (codigo ->
    // categoria CMS pelo nome normalizado).
    const cmsCategoryIdByCode = new Map(
      (await this.prisma.category.findMany({ where: { parentId: null }, select: { id: true, name: true } }))
        .map((c) => [this.normalizeCategoryKey(c.name), c.id]),
    )
    const cmsCodeById = new Map(
      (await this.prisma.category.findMany({ where: { parentId: null }, select: { id: true, name: true } }))
        .map((c) => [c.id, this.normalizeCategory(c.name)]),
    )

    // AEF-062 (29/10/2026): flag de confirmacao de idade por categoria (com
    // heranca), resolvido uma vez por sync inteiro -- nao por produto.
    const ageVerificationFlagsByCode = buildCategoryAgeVerificationFlags(
      await this.prisma.category.findMany({ select: { id: true, name: true, parentId: true, requiresAgeVerification: true } }),
    )

    // 30/09/2026: o ERP passou o EAN 1500 do salmao 5036 (fora do feed) para o
    // 24446, e o sync quebrava todo dia no unique de `ean` ao gravar o 24446.
    // So o sync completo libera: ele ve o feed inteiro, entao quem segura o EAN
    // e nao esta nele saiu do ERP. O incremental ve uma janela e nao pode concluir isso.
    const feedErpIds = new Set(resolved.map((r) => r.erpProductId).filter((id) => id != null))
    const eanHolders = options.releaseReassignedEans
      ? new Map(
          (await this.prisma.product.findMany({
            where: { tenantId: DEFAULT_TENANT_ID, ean: { in: resolved.map((r) => r.mainEan) } },
            select: { id: true, ean: true, erpProductId: true },
          })).map((p) => [p.ean, p]),
        )
      : new Map<string, { id: string; ean: string; erpProductId: number | null }>()

    let synced = 0
    let errors = 0
    // 30/09/2026: o catch so contava -- "errors: 1" sem dizer qual produto.
    const errorItems: Array<{ ean: string; erpProductId: number | null; error: string }> = []
    const indexedIds: string[] = []

    for (const { item, mainEan, secondaryEans, erpProductId, allEans: groupEans } of resolved) {
      try {
        const mapped = groupEans.map((e) => mappingByEan.get(e)).find(Boolean)
        const mappedCategoryCode = mapped?.category?.name
          ? this.normalizeCategory(mapped.category.name)
          : undefined
        // JON-192 (18/09/2026, fase 2 do JON-179): produto sem mapping de
        // classificacao (Solidcom nao manda, so a AntenorApi manda) usa o
        // de-para oficial (match exato, sem keyword) quando o departamento
        // ou a categoriaEcommerce (bebidas) tem correspondencia 1:1
        // confirmada; senao cai no classificador por palavra-chave ja usado
        // pro path classification01-04.
        const departmentCategoryCode = item.ecommerceDepartment
          ? DEPARTMENT_TO_CATEGORY[item.ecommerceDepartment] ||
            (item.ecommerceDepartment === 'Bebidas & Adega' && item.ecommerceCategory
              ? BEVERAGE_CATEGORIA_TO_CATEGORY[item.ecommerceCategory]
              : undefined)
          : undefined
        // Arvore v3 do ERP vence o departamento e-commerce (ver v3CategoryCode).
        // Excecao: Mundo Saudavel e colecao por atributo, nao tipo de produto --
        // a arvore v3 espalha esses itens pelos tipos e a categoria ficaria vazia.
        const siteCategoryCode =
          departmentCategoryCode === 'MUNDO_SAUDAVEL_ESPECIAL'
            ? departmentCategoryCode
            : v3CategoryCode(item.classification01, item.classification02) || departmentCategoryCode
        const ecommerceCategoryCode = !mappedCategoryCode && !siteCategoryCode
          ? this.inferCategoryFromMercadologicalPath(item.ecommerceDepartment, item.ecommerceCategory, undefined, undefined, item.name)
          : undefined
        // 25/09/2026: inverte o JON-192 -- departamento da AntenorApi vence o
        // mapping legado (handoff EAN->categoria, que tinha cafe/acucar em
        // Doces). O mapping so decide quando o ERP nao manda departamento
        // (Solidcom).
        const categoryCode =
          siteCategoryCode ||
          mappedCategoryCode ||
          (ecommerceCategoryCode !== 'NAO_CLASSIFICADO' ? ecommerceCategoryCode : undefined) ||
          'NAO_CLASSIFICADO'

        // Sem promocao o ERP omite o campo, e `undefined` faz o Prisma IGNORAR a
        // coluna no update — ou seja, promocao gravada nunca saia sozinha e ficava
        // eterna na vitrine. So limpamos a partir de uma fonte confiavel para
        // promocao (a janela recente); o GetProdutos em massa serve preco velho e
        // apagaria promocao boa. Ver docs/solidcom-api.md.
        const feedPromoEnded = item.promotionalPriceValidUntil != null && promoDay > spDay(item.promotionalPriceValidUntil)
        const promotionalPrice = feedPromoEnded
          ? null
          : options.clearMissingPromotion
            ? (item.promotionalPrice ?? null)
            : item.promotionalPrice
        // JON-187: mesma logica/motivo do promotionalPrice acima -- so limpa
        // a vigencia quando a promocao em si tambem esta sendo limpa por uma
        // fonte confiavel, senao um GetProdutos em massa sem o campo apagaria
        // a data de uma promocao que a janela recente tinha acabado de gravar.
        const promotionalPriceValidUntil = feedPromoEnded
          ? null
          : options.clearMissingPromotion
            ? (item.promotionalPriceValidUntil ?? null)
            : item.promotionalPriceValidUntil

        const fields = {
          name: item.name,
          // undefined (Solidcom, ou feed sem o campo) nao apaga o gravado.
          erpDescription: item.erpDescription,
          pdvDescription: item.pdvDescription,
          alternativeDescription: item.alternativeDescription,
          classification01: item.classification01,
          classification02: item.classification02,
          classification03: item.classification03,
          classification04: item.classification04,
          price: item.price,
          promotionalPrice,
          promotionalPriceValidUntil,
          stock: item.stock,
          isFractional: item.isFractional || false,
          fractionStep: item.fractionStep ?? null,
          unit: item.unit || 'un',
          category: categoryCode,
          // AEF-062: resolvido a partir do mapa calculado uma vez acima --
          // categoria gatilha (com heranca) menos excecao de tipo (ex.: "Cerveja
          // sem Alcool"). Sempre recalculado no sync (nunca `undefined`): ao
          // contrario de syncOption, nao ha ajuste manual por produto aqui.
          requiresAgeVerification: productRequiresAgeVerification(
            { category: categoryCode, classification03: item.classification03 },
            ageVerificationFlagsByCode,
          ),
          // ecommerceCategory/tags ficam FORA de `fields` de proposito, mesmo
          // motivo do syncOption logo abaixo: so a AntenorApi manda esses
          // campos, o Solidcom nunca manda -- gravar undefined/[] aqui
          // apagaria em todo sync feito so pelo Solidcom o que a AntenorApi
          // ja tinha gravado direito.
          // syncOption fica FORA de `fields`: no update ele so pode ser escrito
          // quando o ERP realmente mandou o campo (ver comentario em
          // solidcom-erp.service.ts). Aplicado logo abaixo, por branch.
          badges: item.badges,
          origin: item.origin,
        }
        const erpActive = item.active !== false

        // Produto ja existente do mesmo id_produto (mesmo se o ean principal
        // mudou de nome no ERP) tem prioridade sobre o lookup por ean, senao
        // um re-sync com EAN principal diferente criaria um produto duplicado.
        // Fallback por EAN (qualquer um do grupo) e obrigatorio: produtos
        // sincronizados antes deste fix ainda tem erpProductId=null no banco,
        // entao o lookup por erpProductId nao acha nada e cairia no create()
        // -- que quebra com EAN unique constraint, porque o produto ja existe.
        const existing =
          (erpProductId != null
            ? await this.prisma.product.findFirst({
                where: { tenantId: DEFAULT_TENANT_ID, erpProductId },
              })
            : null) ??
          (await this.prisma.product.findFirst({
            where: { tenantId: DEFAULT_TENANT_ID, ean: { in: groupEans } },
          }))

        // Produto novo precisa de um valor; ESTOQUE e o default seguro (so
        // vende com estoque). Produto que ja existe so tem o syncOption tocado
        // se o ERP mandou o campo -- senao preserva o que esta gravado, que
        // veio do ultimo sync completo ou de ajuste manual no admin.
        // Ajustes do admin (ocultar, sempre a venda, categoria) vencem o ERP.
        // "Ocultar até" (16/10/2026): passado o prazo, resolveSiteVisibility
        // devolve null e o sync volta a seguir o ERP sozinho, sem exigir que
        // o lojista lembre de reativar manualmente.
        const visibilityExpired =
          existing?.siteVisibility === 'OCULTO' && !!existing?.siteVisibilityUntil && existing.siteVisibilityUntil <= new Date()
        const effective = applySiteVisibility(
          { active: erpActive, syncOption: item.syncOption || existing?.syncOption || 'ESTOQUE' },
          resolveSiteVisibility(existing?.siteVisibility, existing?.siteVisibilityUntil),
        )
        const overrideCategoryCode = existing?.categoryOverrideId ? cmsCodeById.get(existing.categoryOverrideId) : undefined
        const holder = eanHolders.get(mainEan)
        if (holder && holder.id !== existing?.id && holder.erpProductId != null && holder.erpProductId !== erpProductId && !feedErpIds.has(holder.erpProductId)) {
          // EAN "1500#5036": unico, inativo, e diz de onde veio.
          await this.prisma.product.update({ where: { id: holder.id }, data: { ean: `${mainEan}#${holder.erpProductId}`, active: false } })
        }
        const product = existing
          ? await this.prisma.product.update({
              where: { id: existing.id },
              data: {
                ...fields,
                ...(overrideCategoryCode
                  ? {
                      category: overrideCategoryCode,
                      // AEF-062: categoria manual do admin tambem decide o flag de
                      // idade -- sem isso, produto movido pra fora de Adega/Tabacaria
                      // continuaria marcado ate o proximo recompute em massa.
                      requiresAgeVerification: productRequiresAgeVerification(
                        { category: overrideCategoryCode, classification03: item.classification03 },
                        ageVerificationFlagsByCode,
                      ),
                    }
                  : {}),
                active: effective.active,
                erpActive,
                ean: mainEan,
                erpProductId,
                secondaryEans,
                ...(item.syncOption ? { erpSyncOption: item.syncOption } : {}),
                ...(item.syncOption || existing.siteVisibility === 'SEMPRE' ? { syncOption: effective.syncOption } : {}),
                ...(item.ecommerceCategory ? { ecommerceCategory: item.ecommerceCategory } : {}),
                ...(item.ecommerceTags ? { tags: item.ecommerceTags } : {}),
                // Prazo do "Ocultar até" vencido: limpa o ajuste pra admin
                // mostrar "Automático" de novo, em vez de "Oculto" com data passada.
                ...(visibilityExpired ? { siteVisibility: null, siteVisibilityUntil: null } : {}),
              },
            })
          : await this.prisma.product.create({
              data: {
                ...fields,
                active: erpActive,
                erpActive,
                ean: mainEan,
                erpProductId,
                secondaryEans,
                syncOption: item.syncOption || 'ESTOQUE',
                erpSyncOption: item.syncOption || 'ESTOQUE',
                ecommerceCategory: item.ecommerceCategory,
                tags: item.ecommerceTags ?? [],
              },
            })

        await this.ensureProductMasterFromLegacyProduct(product)

        const departmentCategoryId =
          (overrideCategoryCode && existing?.categoryOverrideId) || (siteCategoryCode ? cmsCategoryIdByCode.get(siteCategoryCode) : undefined)
        if (departmentCategoryId) {
          if (mappingByEan.get(mainEan)?.categoryId !== departmentCategoryId) {
            const source = overrideCategoryCode ? 'admin' : 'antenor_api'
            await this.prisma.productCategoryMapping.upsert({
              where: { ean: mainEan },
              update: { categoryId: departmentCategoryId, subCategoryId: null, source },
              create: { ean: mainEan, categoryId: departmentCategoryId, source },
            })
          }
        }

        this.adoptPhotoFromOtherEan(mainEan, groupEans)
        indexedIds.push(product.id)

        synced += 1
      } catch (error) {
        errors += 1
        errorItems.push({ ean: mainEan, erpProductId, error: error instanceof Error ? error.message.slice(-300) : String(error) })
      }
    }


    return { synced, errors, errorItems, indexedIds }
  }

  /**
   * Confere no ERP, produto a produto, cada promocao que temos no ar.
   *
   * O `GetProdutos` em massa serve preco desatualizado e nunca desliga promocao;
   * `GetProdutosEAN` bate com o PDV. Como so consultamos os que ja estao marcados
   * como promocao (dezenas, nao 15 mil), o custo e baixo e o ganho e direto:
   * promocao que saiu do ar no PDV para de aparecer para o cliente.
   */
  async reconcilePromotions() {
    const flagged = await this.prisma.product.findMany({
      where: {
        active: true,
        promotionalPrice: { not: null, gt: 0 },
      },
      select: { id: true, ean: true, price: true, promotionalPrice: true },
    })

    let confirmed = 0
    let cleared = 0
    let unreachable = 0
    const clearedItems: Array<{ ean: string; promotionalPrice: number }> = []

    for (const product of flagged) {
      const fresh = await this.solidcomERPService.fetchByEan(product.ean)
      if (!fresh) {
        unreachable += 1
        continue
      }

      if (fresh.promotionalPrice != null && fresh.promotionalPrice > 0) {
        confirmed += 1
        continue
      }

      await this.prisma.product.update({
        where: { id: product.id },
        data: { promotionalPrice: null },
      })
      clearedItems.push({ ean: product.ean, promotionalPrice: Number(product.promotionalPrice) })
      cleared += 1
    }

    if (clearedItems.length) {
      await this.prisma.priceAuditLog.createMany({
        data: clearedItems.map((item) => ({
          tenantId: DEFAULT_TENANT_ID,
          productId: flagged.find((p) => p.ean === item.ean)?.id ?? null,
          action: 'PROMOTION_ENDED',
          oldValue: { promotionalPrice: item.promotionalPrice },
          newValue: { promotionalPrice: null },
          createdBy: 'erp-reconcile',
        })),
      })
      await this.productSearchService.indexProductsByIds(
        flagged.filter((p) => clearedItems.some((c) => c.ean === p.ean)).map((p) => p.id),
      )
    }

    this.logger.log(
      `Reconciliacao de promocoes: ${confirmed} confirmadas, ${cleared} encerradas, ${unreachable} sem resposta do ERP`,
    )

    return { checked: flagged.length, confirmed, cleared, unreachable, clearedItems }
  }

  /**
   * Sync incremental: aplica so o que o ERP alterou nas ultimas `hours` horas.
   *
   * Barato o bastante para rodar de hora em hora (~2s, ~60 KB) contra os ~190s
   * e 10,5 MB do sync completo. E o caminho para produto novo e promocao nova
   * chegarem rapido na vitrine.
   *
   * Registra cada mudanca de preco, promocao ou entrada de produto novo em
   * `PriceAuditLog`, para dar rastro do que o ERP mexeu e quando.
   */
  async syncRecentFromERP(hours = 2) {
    if (this.erpSyncRunning) {
      return { success: true, skipped: true, reason: 'Sync do ERP ja em andamento (outra chamada em voo).', changed: 0 }
    }
    this.erpSyncRunning = true
    try {
      return await this.syncRecentFromERPUnclaimed(hours)
    } finally {
      this.erpSyncRunning = false
    }
  }

  private async syncRecentFromERPUnclaimed(hours = 2) {
    const source = await this.resolveCatalogSource()
    if (!source) {
      return { success: true, skipped: true, reason: 'Nenhum conector de ERP habilitado (Solidcom ou AntenorApi)', changed: 0 }
    }

    const items =
      source === 'antenorapi'
        ? await this.antenorApiService.fetchRecentChanges(hours)
        : await this.solidcomERPService.fetchRecentChanges(hours)
    this.lastRecentSync = { at: new Date().toISOString(), received: items.length }
    if (!items.length) {
      return { success: true, window: `${hours}h`, received: 0, changed: 0, changes: [] }
    }

    const eans = items.map((item) => String(item.ean || '').trim()).filter(Boolean)
    const before = await this.prisma.product.findMany({
      where: { ean: { in: eans } },
      select: { id: true, ean: true, price: true, promotionalPrice: true, stock: true },
    })
    const beforeByEan = new Map(before.map((p) => [p.ean, p]))

    // clearMissingPromotion: a janela recente e confiavel para estado de promocao
    // (bate com o GetProdutosEAN), entao ela pode encerrar promocao que saiu do ar.
    const { synced, errors, errorItems, indexedIds } = await this.applyErpProducts(items, {
      clearMissingPromotion: true,
    })

    // Diff so do que interessa comercialmente: preco, promocao e produto novo.
    // Estoque muda o tempo todo e polui o log.
    const num = (value: unknown) => (value == null ? null : Number(value))
    const changes: Array<{
      ean: string
      kind: 'NEW_PRODUCT' | 'PRICE_CHANGED' | 'PROMOTION_STARTED' | 'PROMOTION_ENDED' | 'PROMOTION_CHANGED'
      old: { price: number | null; promotionalPrice: number | null } | null
      new: { price: number | null; promotionalPrice: number | null }
    }> = []

    for (const item of items) {
      const ean = String(item.ean || '').trim()
      if (!ean) continue

      const prev = beforeByEan.get(ean)
      const next = { price: num(item.price), promotionalPrice: num(item.promotionalPrice) }

      if (!prev) {
        changes.push({ ean, kind: 'NEW_PRODUCT', old: null, new: next })
        continue
      }

      const old = { price: num(prev.price), promotionalPrice: num(prev.promotionalPrice) }
      const hadPromo = old.promotionalPrice != null && old.promotionalPrice > 0
      const hasPromo = next.promotionalPrice != null && next.promotionalPrice > 0

      if (!hadPromo && hasPromo) changes.push({ ean, kind: 'PROMOTION_STARTED', old, new: next })
      else if (hadPromo && !hasPromo) changes.push({ ean, kind: 'PROMOTION_ENDED', old, new: next })
      else if (hadPromo && hasPromo && old.promotionalPrice !== next.promotionalPrice)
        changes.push({ ean, kind: 'PROMOTION_CHANGED', old, new: next })
      else if (old.price !== next.price) changes.push({ ean, kind: 'PRICE_CHANGED', old, new: next })
    }

    if (changes.length) {
      const idByEan = new Map(
        (
          await this.prisma.product.findMany({
            where: { ean: { in: changes.map((c) => c.ean) } },
            select: { id: true, ean: true },
          })
        ).map((p) => [p.ean, p.id]),
      )

      await this.prisma.priceAuditLog.createMany({
        data: changes.map((change) => ({
          tenantId: DEFAULT_TENANT_ID,
          productId: idByEan.get(change.ean) ?? null,
          action: change.kind,
          oldValue: change.old ?? undefined,
          newValue: change.new,
          createdBy: 'erp-sync',
        })),
      })

      this.logger.log(
        `Sync incremental (${hours}h): ${changes.length} mudancas comerciais — ` +
          `${changes.filter((c) => c.kind === 'NEW_PRODUCT').length} novos, ` +
          `${changes.filter((c) => c.kind.startsWith('PROMOTION')).length} de promocao, ` +
          `${changes.filter((c) => c.kind === 'PRICE_CHANGED').length} de preco`,
      )
    }

    await this.productSearchService.indexProductsByIds(indexedIds)

    return {
      success: true,
      window: `${hours}h`,
      received: items.length,
      synced,
      errors,
      errorItems,
      changed: changes.length,
      changes: changes.slice(0, 50),
    }
  }

  private async ensureProductMasterFromLegacyProduct(product: {
    id: string
    tenantId?: string | null
    ean?: string | null
    name?: string | null
    price?: number | null
    promotionalPrice?: number | null
    category?: string | null
    active?: boolean | null
    unit?: string | null
    isFractional?: boolean | null
    fractionStep?: number | null
    classification01?: string | null
  }) {
    const name = String(product.name || '').trim() || 'Produto sem nome'
    const isWeighted = Boolean(product.isFractional)
    const weightStep = isWeighted ? this.resolvePositiveDecimal(product.fractionStep, 0.001) : null

    return this.prisma.productMaster.upsert({
      where: { legacyProductId: product.id },
      create: {
        tenantId: product.tenantId || 'tenant_default',
        ean: product.ean || null,
        sku: product.ean || null,
        name,
        normalizedName: this.normalizeCatalogName(name),
        status: product.active === false ? 'INACTIVE' : 'ACTIVE',
        unitType: this.toCatalogUnitType(product.unit, isWeighted),
        baseUnit: product.unit || null,
        isWeighted,
        minWeight: weightStep,
        weightStep,
        averageWeight: weightStep,
        isPerishable: this.isPerishableProduct(product),
        legacyProductId: product.id,
        legacyPrice: this.resolvePositiveDecimal(product.price, null),
        legacyPromotionalPrice: this.resolvePositiveDecimal(product.promotionalPrice, null),
        legacyCategory: product.category || null,
      },
      update: {
        tenantId: product.tenantId || 'tenant_default',
        ean: product.ean || null,
        sku: product.ean || null,
        name,
        normalizedName: this.normalizeCatalogName(name),
        status: product.active === false ? 'INACTIVE' : 'ACTIVE',
        unitType: this.toCatalogUnitType(product.unit, isWeighted),
        baseUnit: product.unit || null,
        isWeighted,
        minWeight: weightStep,
        weightStep,
        averageWeight: weightStep,
        isPerishable: this.isPerishableProduct(product),
        legacyPrice: this.resolvePositiveDecimal(product.price, null),
        legacyPromotionalPrice: this.resolvePositiveDecimal(product.promotionalPrice, null),
        legacyCategory: product.category || null,
      },
    })
  }

  private async resolveProductMaster(productId: string, context?: Partial<ProductTenantContext>) {
    const productMaster = await this.prisma.productMaster.findFirst({
      where: {
        ...(context?.tenantId ? { tenantId: context.tenantId } : {}),
        OR: [{ id: productId }, { legacyProductId: productId }],
      },
    })

    if (!productMaster) {
      const legacyProduct = await this.prisma.product.findFirst({
        where: {
          id: productId,
          ...tenantStoreWhere(context),
        },
      })
      if (legacyProduct) return this.ensureProductMasterFromLegacyProduct(legacyProduct)
    }

    if (!productMaster) {
      throw new NotFoundException('Produto canonico nao encontrado.')
    }

    return productMaster
  }

  private async assertSubstituteAvailable(productMaster: { legacyProductId?: string | null; status: string; name: string }) {
    if (productMaster.status !== 'ACTIVE') {
      throw new BadRequestException('Substituto indisponivel.')
    }

    if (!productMaster.legacyProductId) return

    const legacy = await this.prisma.product.findUnique({
      where: { id: productMaster.legacyProductId },
      select: { active: true, syncOption: true, stock: true },
    })

    if (!legacy || legacy.active === false || String(legacy.syncOption || '').toUpperCase() === 'NUNCA') {
      throw new BadRequestException('Substituto indisponivel.')
    }

    const requiresStock = String(legacy.syncOption || 'ESTOQUE').toUpperCase() !== 'SEMPRE'
    if (requiresStock && legacy.stock != null && Number(legacy.stock) <= 0) {
      throw new BadRequestException('Substituto indisponivel.')
    }
  }

  private normalizeCatalogName(name: string) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()
  }

  private toCatalogUnitType(unit?: string | null, isWeighted?: boolean) {
    if (isWeighted) return 'VARIABLE_WEIGHT'
    const normalized = String(unit || '').trim().toLowerCase()
    if (['kg', 'quilo'].includes(normalized)) return 'KG'
    if (['g', 'gr', 'grama'].includes(normalized)) return 'G'
    if (['l', 'lt', 'litro'].includes(normalized)) return 'L'
    if (normalized === 'ml') return 'ML'
    if (['cx', 'pack', 'pct', 'fardo'].includes(normalized)) return 'PACK'
    return 'UNIT'
  }

  private resolvePositiveDecimal(value: number | null | undefined, fallback: number | null) {
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
    return fallback
  }

  private isPerishableProduct(product: { classification01?: string | null; category?: string | null }) {
    const text = `${product.classification01 || ''} ${product.category || ''}`.toLowerCase()
    return ['flv', 'hort', 'acougue', 'carnes', 'latic', 'frios', 'congel'].some((term) => text.includes(term))
  }

  private parseSearchQuery(search?: string): ParsedSearch {
    const raw = String(search || '').trim()
    if (!raw) {
      return { text: '', excludes: [] }
    }

    let remaining = raw
    const excludes: string[] = []
    let category: string | undefined
    let minPrice: number | undefined
    let maxPrice: number | undefined

    const rangeMatch = remaining.match(/(?:preco|preço)\s*:\s*(\d+(?:[.,]\d+)?)\s*\.\.\s*(\d+(?:[.,]\d+)?)/i)
    if (rangeMatch) {
      minPrice = Number(rangeMatch[1].replace(',', '.'))
      maxPrice = Number(rangeMatch[2].replace(',', '.'))
      remaining = remaining.replace(rangeMatch[0], ' ')
    }

    const singlePriceMatch = remaining.match(/(?:preco|preço)\s*(<=|>=|<|>)\s*(\d+(?:[.,]\d+)?)/i)
    if (singlePriceMatch) {
      const value = Number(singlePriceMatch[2].replace(',', '.'))
      if (singlePriceMatch[1] === '>' || singlePriceMatch[1] === '>=') minPrice = value
      if (singlePriceMatch[1] === '<' || singlePriceMatch[1] === '<=') maxPrice = value
      remaining = remaining.replace(singlePriceMatch[0], ' ')
    }

    const categoryMatch = remaining.match(/(?:cat|categoria)\s*:\s*([\w_-]+)/i)
    if (categoryMatch) {
      category = this.normalizeCategory(categoryMatch[1])
      remaining = remaining.replace(categoryMatch[0], ' ')
    }

    const tokens = remaining.split(/\s+/).filter(Boolean)
    const cleanTokens: string[] = []
    for (const token of tokens) {
      if (token.startsWith('-') && token.length > 1) {
        excludes.push(this.normalizeQueryToken(token.slice(1)))
      } else {
        cleanTokens.push(this.normalizeQueryToken(token))
      }
    }

    return {
      text: cleanTokens.join(' ').trim(),
      category,
      minPrice,
      maxPrice,
      excludes,
    }
  }

    private normalizeQueryToken(token: string) {
    const lower = token.trim().toLowerCase()
    return QUERY_TERM_ALIASES[lower] || token
  }

    private normalizeFreeTextQuery(text: string) {
      return text
        .split(/\s+/)
        .filter(Boolean)
        .map((token) => this.normalizeQueryToken(token))
        .join(' ')
        .trim()
    }

  // Busca os mapeamentos de uma categoria e retorna a condição Prisma.
  // Retorna null se a categoria existe mas não tem mapeamentos (→ esconde produtos).
  // Retorna undefined se a categoria não existe no banco (→ usa filtro legacy por campo category).
  private async buildCategoryFilterFromMappings(categoryCode: string): Promise<Record<string, any> | null | undefined> {
    // Normaliza o código recebido para comparar contra o nome armazenado (que pode ser
    // human-readable como "Hortifruti" ou código como "HORTIFRUTI" ou "FLV")
    const normInput = this.normalizeCategoryKey(categoryCode)

    // Carrega categorias com mapeamentos legados e hierarquia N1/N2
    const allCategories = await this.prisma.category.findMany({
      include: { classificationMappings: true },
    })

    const category = allCategories.find(
      (c) => this.normalizeCategoryKey(c.name) === normInput
    )

    if (!category) return undefined // Categoria não registrada: usa filtro legacy

    // 1) Prioriza mapeamentos legados de classificação quando habilitado e existentes
    if (this.useLegacyClassificationMappings && category.classificationMappings.length > 0) {
      const orConditions = category.classificationMappings.map((m) => {
        const field = `classification0${m.classificationLevel}`
        return { [field]: m.classificationValue }
      })

      return { OR: orConditions }
    }

    // 2) Fallback para o novo modelo EAN -> N1/N2
    // Quando a categoria selecionada é N1, inclui mapeamentos do próprio N1 e de todas as N2 filhas.
    const descendantIds = category.parentId
      ? []
      : allCategories
          .filter((item) => item.parentId === category.id)
          .map((item) => item.id)

    const targetCategoryIds = [category.id, ...descendantIds]

    const eanRows = await this.prisma.productCategoryMapping.findMany({
      where: {
        OR: [
          { categoryId: { in: targetCategoryIds } },
          { subCategoryId: { in: targetCategoryIds } },
        ],
      },
      select: { ean: true },
      take: 30000,
    })

    if (eanRows.length === 0) return null

    return { ean: { in: eanRows.map((row) => row.ean) } }
  }

  // Filtro global do storefront: produto visível somente se casar com algum
  // mapeamento de classificação (em qualquer nível 1..4).
  private async buildStorefrontVisibilityFilterByMappings(): Promise<Record<string, any> | null> {
    // 1) Modelo legado por classificação (apenas quando explicitamente habilitado)
    if (this.useLegacyClassificationMappings) {
      const mappings = await this.prisma.categoryClassificationMapping.findMany({
        select: {
          classificationLevel: true,
          classificationValue: true,
        },
      })

      if (mappings.length > 0) {
      const level1 = new Set<string>()
      const level2 = new Set<string>()
      const level3 = new Set<string>()
      const level4 = new Set<string>()

      for (const mapping of mappings) {
        const value = String(mapping.classificationValue || '').trim()
        if (!value) continue
        if (mapping.classificationLevel === 1) level1.add(value)
        if (mapping.classificationLevel === 2) level2.add(value)
        if (mapping.classificationLevel === 3) level3.add(value)
        if (mapping.classificationLevel === 4) level4.add(value)
      }

      const orConditions: Record<string, any>[] = []
      if (level1.size > 0) orConditions.push({ classification01: { in: Array.from(level1) } })
      if (level2.size > 0) orConditions.push({ classification02: { in: Array.from(level2) } })
      if (level3.size > 0) orConditions.push({ classification03: { in: Array.from(level3) } })
      if (level4.size > 0) orConditions.push({ classification04: { in: Array.from(level4) } })

        if (orConditions.length > 0) return { OR: orConditions }
      }
    }

    // 2) Modelo novo por EAN mapeado (M-CAT)
    const eanRows = await this.prisma.productCategoryMapping.findMany({
      select: { ean: true },
      take: 30000,
    })

    if (eanRows.length === 0) return null

    return { ean: { in: eanRows.map((row) => row.ean) } }
  }

  private buildPrismaWhere(parsed: ParsedSearch, category?: string, mercadologicalFilters?: MercadologicalFilters, notOffered: Set<string> = new Set(['TABACARIA'])) {    const where: Record<string, any> = { active: true }
    if (category) where["category"] = category
    // "contains" em vez de igualdade exata: o valor gravado tem prefixo
    // numerico ("02 - BOVINOS"), mas o "Ver mais" da vitrine manda so o nome
    // ("Bovinos") -- ver buildLinkVerTudo em home-vitrines.service.ts.
    if (mercadologicalFilters?.classification01) where['classification01'] = { contains: mercadologicalFilters.classification01, mode: 'insensitive' }
    if (mercadologicalFilters?.classification02) where['classification02'] = { contains: mercadologicalFilters.classification02, mode: 'insensitive' }
    if (mercadologicalFilters?.classification03) where['classification03'] = { contains: mercadologicalFilters.classification03, mode: 'insensitive' }
    if (mercadologicalFilters?.classification04) where['classification04'] = { contains: mercadologicalFilters.classification04, mode: 'insensitive' }

    if (typeof parsed.minPrice === "number" || typeof parsed.maxPrice === "number") {
      where["price"] = {
        ...(typeof parsed.minPrice === "number" ? { gte: parsed.minPrice } : {}),
        ...(typeof parsed.maxPrice === "number" ? { lte: parsed.maxPrice } : {}),
      }
    }

    const andConditions: any[] = []
    // TABACARIA e departamento oculto no admin nao sao oferecidos na listagem
    // sem filtro -- so aparecem se o cliente abrir a categoria ou pesquisar
    // (Jonathan, 22/09 e 29/09/2026). Continuam vendaveis por esses caminhos.
    const hidden = [...notOffered].filter((code) => code !== category)
    if (!parsed.text && hidden.length) {
      andConditions.push({ category: { notIn: hidden } })
    }
    andConditions.push(
      { syncOption: { not: "NUNCA" } },
      {
        OR: [{ syncOption: "SEMPRE" }, { AND: [{ syncOption: { in: ['ESTOQUE', 'ESTQOUE'] } }, { stock: { gt: 0 } }] }],
      },
    )

    if (parsed.text) {
      andConditions.push({
        OR: [
          { name: { contains: parsed.text, mode: "insensitive" } },
          { alternativeDescription: { contains: parsed.text, mode: "insensitive" } },
          { ean: { contains: parsed.text, mode: "insensitive" } },
        ],
      })
    }

    for (const term of parsed.excludes) {
      andConditions.push({
        NOT: [
          { name: { contains: term, mode: "insensitive" } },
          { alternativeDescription: { contains: term, mode: "insensitive" } },
          { ean: { contains: term, mode: "insensitive" } },
        ],
      })
    }

    if (andConditions.length > 0) where["AND"] = andConditions

    return where
  }

  private normalizeCategory(category?: string) {
    if (!category) return undefined
    const normalized = this
      .normalizeCategoryKey(category)
      .replace(/__+/g, '_')
    if (!normalized) return undefined

    const aliasMap: Record<string, string> = {
      // A categoria comercial oficial no CMS chama-se "Adega, Vinhos &
      // Espumantes" (normaliza para ADEGA_VINHOS_ESPUMANTES). Produtos ja sao
      // gravados com esse codigo (apply-category-mappings.ts); sem este
      // alias, filtrar por "Adega"/"ADEGA" (ex.: WinePage.tsx) nao casava
      // com nenhum produto e a pagina da Adega ficava vazia.
      ADEGA: 'ADEGA_VINHOS_ESPUMANTES',
      VINHO: 'ADEGA_VINHOS_ESPUMANTES',
      VINHOS: 'ADEGA_VINHOS_ESPUMANTES',
      GERAL: 'NAO_CLASSIFICADO',
      CERVEJA: 'CERVEJAS',
      CERVEJAS: 'CERVEJAS',
      HIGIENE: 'HIGIENE_PESSOAL',
      FLV: 'HORTIFRUTI',
      HORTI_FRUTI: 'HORTIFRUTI',
      HORTIFRUTI: 'HORTIFRUTI',
    }

    if (aliasMap[normalized]) return aliasMap[normalized]

    return normalized
  }

  private normalizeClassificationFilter(value?: string) {
    const normalized = String(value || '').trim()
    return normalized || undefined
  }

  private inferCategoryFromMercadologicalPath(
    classification01?: string | null,
    classification02?: string | null,
    classification03?: string | null,
    classification04?: string | null,
    name?: string | null,
    alternativeDescription?: string | null,
  ) {
    const source = this.normalizeSourceText(
      `${classification01 || ''} ${classification02 || ''} ${classification03 || ''} ${classification04 || ''} ${name || ''} ${alternativeDescription || ''}`,
    )

    for (const catalogItem of CATEGORY_CATALOG) {
      if (catalogItem.keywords.some((keyword) => source.includes(this.normalizeSourceText(keyword)))) {
        return catalogItem.code
      }
    }

    for (const rule of CLASSIFICATION_ROOT_FALLBACKS) {
      if (source.includes(rule.pattern)) {
        return rule.category
      }
    }

    return this.inferCategoryFromClassificationLabel(classification01, classification02, classification03) || 'NAO_CLASSIFICADO'
  }

  private inferCategoryFromClassificationLabel(
    classification01?: string | null,
    classification02?: string | null,
    classification03?: string | null,
  ) {
    const candidates = [classification01, classification02, classification03]
      .filter((value): value is string => Boolean(value && value.trim()))
      .map((value) => this.normalizeSourceText(value))

    for (const candidate of candidates) {
      const withoutPrefix = candidate.replace(/^\d+\s*[-|]\s*/, '').trim()
      if (!withoutPrefix) continue

      const normalized = this.normalizeCategory(withoutPrefix.replace(/\s+/g, '_'))
      if (normalized && !this.isPlaceholderCategory(normalized)) {
        return normalized
      }
    }

    return undefined
  }

  private isPlaceholderCategory(code?: string) {
    if (!code) return true
    return code === 'GERAL' || code === 'NAO_CLASSIFICADO'
  }

  private toCustomerFacingProduct<T extends { name?: string | null; titleMask?: string | null; titleMaskShort?: string | null } & FractionalSource>(product: T) {
    const mask = String(product.titleMask || '').trim() || String(product.titleMaskShort || '').trim()
    const effective = resolveEffectiveFractional(product)

    if (!mask && effective.fractionalSource !== 'manual') return product

    return {
      ...product,
      ...(mask ? { name: mask } : {}),
      isFractional: effective.isFractional,
      fractionStep: effective.fractionStep,
    }
  }

  private normalizeSourceText(value: string) {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  }

  private normalizeCategoryKey(value: string) {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
  }

}
