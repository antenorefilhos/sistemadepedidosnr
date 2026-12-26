import { Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../common/prisma.service'
import { isProductSellable } from '../../common/product-availability'
import { eansWithPhoto } from '../../common/product-photos'
import { winstonLogger } from '../../common/logger'
import { AntenorApiService } from '../integrations/antenor-api.service'
import { TelegramService } from '../notifications/telegram.service'
import { EmailService } from '../notifications/email.service'

// Check-up diario (pedido do Jonathan, 28/09/2026): "sempre tem um problema
// que ninguem viu". Cada verificacao aqui e um erro real que ja aconteceu e
// so foi achado no olho -- vira regra para nao voltar sem aviso. Resultado vai
// para o Telegram (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID), via TelegramService
// (compartilhado com MissingProductsMonitor desde 17/10/2026).
// Para acrescentar uma regra: um item a mais em runChecks(), com o motivo.

export type CheckResult = { name: string; ok: boolean; detail: string }

const SAMPLE = 5
const PHOTO_CHECK = 'Produto à venda sem foto'
const sample = (items: string[]) => items.slice(0, SAMPLE).join('; ') + (items.length > SAMPLE ? ` (+${items.length - SAMPLE})` : '')

// Palavra toda em maiuscula com 4+ letras (siglas conhecidas de fora):
// sinal de nome cru do ERP ("CERVEJA PILSEN ANTARCTICA LATA").
const SIGLAS = new Set(['AEF', 'UHT', 'IPA', 'APA', 'PET', 'KIDS', 'ZERO', 'MAX', 'PLUS', 'GOLD', 'LIGHT', 'DIET', 'BRUT', 'IGT', 'DOC', 'DOCG', 'VSOP', 'LED'])
export const looksRaw = (name: string) =>
  name.split(/\s+/).filter((w) => /^[A-ZÀ-Ú]{4,}$/.test(w) && !SIGLAS.has(w)).length >= 2

/**
 * Cobertura do sitemap. O `buildSitemap` tira de proposito o produto NUNCA (a API o
 * retirou do site), entao o esperado exclui esses; contar todos os ativos dava falso
 * alarme em 02/12/2026 (2033 URLs contra 2276 ativos, sendo 291 NUNCA). A comparacao
 * e so com URLs de produto: categorias, receitas e paginas fixas nao entram na conta.
 */
export function sitemapCoverage(xml: string, active: { erpProductId: number | null; syncOption: string | null }[]) {
  const urls = (xml.match(/<url>/g) || []).length
  const productUrls = (xml.match(/<loc>[^<]*\/(?:p|produto)\/[^<]*<\/loc>/g) || []).length
  const expected = active.filter((p) => p.erpProductId && p.syncOption !== 'NUNCA').length
  return { urls, productUrls, expected, ok: productUrls >= expected * 0.9 }
}

@Injectable()
export class CheckupService {
  /** Ultimo resultado, para o rodape do painel do admin (em memoria; some a cada deploy). */
  private last: { at: string; results: CheckResult[] } | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly antenorApi: AntenorApiService,
    private readonly telegram: TelegramService,
    private readonly email: EmailService,
  ) {}

  @Cron(process.env.CHECKUP_CRON || '30 6 * * *', { name: 'checkup-diario', timeZone: 'America/Sao_Paulo' })
  async scheduled() {
    try {
      await this.runAndNotify()
    } catch (error) {
      winstonLogger.error('checkup_falhou', { error: error instanceof Error ? error.stack : String(error) })
    }
  }

  async runAndNotify() {
    const results = await this.runChecks()
    const sent = await this.telegram.send(this.format(results))
    winstonLogger.info('checkup_executado', { falhas: results.filter((r) => !r.ok).length, telegram: sent })
    return { results, telegram: sent }
  }

  async runChecks(): Promise<CheckResult[]> {
    const results: CheckResult[] = []
    const run = async (name: string, fn: () => Promise<Omit<CheckResult, 'name'>>) => {
      try {
        results.push({ name, ...(await fn()) })
      } catch (error) {
        results.push({ name, ok: false, detail: `não consegui fazer esta verificação (${error instanceof Error ? error.message : error})` })
      }
    }

    const active = await this.prisma.product.findMany({
      where: { active: true },
      select: { id: true, ean: true, name: true, price: true, erpProductId: true, syncOption: true, stock: true, active: true },
    })

    let feed: Awaited<ReturnType<AntenorApiService['syncProducts']>>['data'] = []

    // 1) 25/09: tomate/batata/cebola vendiam na loja e sumiram do site.
    await run('Produto do feed escondido no site', async () => {
      feed = (await this.antenorApi.syncProducts()).data
      const activeIds = new Set(active.map((p) => p.erpProductId))
      const hidden = feed.filter((f) => f.erpProductId && isProductSellable(f) && !activeIds.has(f.erpProductId))
      return { ok: hidden.length === 0, detail: hidden.length ? `${hidden.length}: ${sample(hidden.map((h) => h.name))}` : `feed com ${feed.length} linhas, nada escondido` }
    })

    // 1b) 27/09: /alterados divergia do feed completo (nome cru) e o sync de
    // hora em hora desfazia o sync completo. Mesmo SKU tem de vir igual nos dois.
    await run('Simetria feed completo x atualização de hora em hora', async () => {
      if (feed.length === 0) return { ok: false, detail: 'feed completo indisponível' }
      const recent = await this.antenorApi.fetchRecentChanges(24)
      const byId = new Map(feed.map((f) => [f.erpProductId, f]))
      const diffs: string[] = []
      for (const r of recent) {
        const f = byId.get(r.erpProductId)
        if (!f) continue
        const fields = (['name', 'price', 'promotionalPrice', 'syncOption', 'active'] as const).filter((k) => (r[k] ?? null) !== (f[k] ?? null))
        if (fields.length) diffs.push(`${r.erpProductId} (${fields.join(', ')})`)
      }
      return { ok: diffs.length === 0, detail: diffs.length ? `${diffs.length}: ${sample(diffs)}` : `${recent.length} alterados, todos iguais ao feed` }
    })

    // 2) 27/09: o sync de hora em hora trazia nome cru em caixa alta.
    await run('Nome fora do padrão (caixa alta)', async () => {
      const raw = active.filter((p) => looksRaw(p.name))
      return { ok: raw.length === 0, detail: raw.length ? `${raw.length}: ${sample(raw.map((p) => p.name))}` : 'nenhum' }
    })

    await run('Produto ativo com preço zero', async () => {
      const zero = active.filter((p) => !(p.price > 0))
      return { ok: zero.length === 0, detail: zero.length ? `${zero.length}: ${sample(zero.map((p) => p.name))}` : 'nenhum' }
    })

    // 3) 26/09: as 10 "Taxa Entrega" ficaram a venda como produto.
    await run('Item interno à venda (taxa/sacola)', async () => {
      const internal = active.filter((p) => /^(taxa\s+entrega|sacola|saco\s+farinha\s+vazio)/i.test(p.name))
      return { ok: internal.length === 0, detail: internal.length ? sample(internal.map((p) => p.name)) : 'nenhum' }
    })

    // 4) Pedido sem DAV nao existe no PDV: o separador nao consegue puxar.
    await run('Pedido sem DAV (últimas 24 h)', async () => {
      const since = new Date(Date.now() - 24 * 3600_000)
      const limit = new Date(Date.now() - 15 * 60_000)
      const orders = await this.prisma.order.findMany({
        where: { createdAt: { gte: since, lte: limit }, erpDav: null, status: { notIn: ['CANCELLED', 'REFUNDED'] } },
        select: { id: true, createdAt: true },
      })
      return { ok: orders.length === 0, detail: orders.length ? `${orders.length}: ${sample(orders.map((o) => `#${o.id.slice(-8).toUpperCase()}`))}` : 'nenhum' }
    })

    // 5) Faturamento: pedido faturado no caixa que nao avancou no site.
    await run('Pedido parado aguardando o caixa (> 3 h)', async () => {
      const orders = await this.prisma.order.findMany({
        where: { status: 'READY_FOR_CHECKOUT', updatedAt: { lte: new Date(Date.now() - 3 * 3600_000) } },
        select: { id: true, erpDav: true },
      })
      return { ok: orders.length === 0, detail: orders.length ? sample(orders.map((o) => `DAV ${o.erpDav ?? '?'}`)) : 'nenhum' }
    })

    // 6) Google: sitemap dinamico e pagina de produto renderizada no servidor.
    await run('Google (sitemap e página de produto)', async () => {
      const site = String(process.env.FRONTEND_URL || '').replace(/\/+$/, '')
      const xml = await (await fetch(`${site}/sitemap.xml`)).text()
      const cover = sitemapCoverage(xml, active)
      const firstProduct = (xml.match(/<loc>([^<]*\/p\/[^<]*)<\/loc>/) || [])[1]
      const page = firstProduct ? await fetch(firstProduct) : null
      const html = page ? await page.text() : ''
      const pageOk = Boolean(page?.ok && /og:title/.test(html) && /application\/ld\+json/.test(html))
      const ok = cover.ok && pageOk
      return { ok, detail: `sitemap com ${cover.productUrls} URLs de produto (${cover.expected} produtos no site, ${cover.urls} URLs no total); página de produto ${pageOk ? 'ok' : 'SEM conteúdo para o Google'}` }
    })

    // 7) Compre-junto: cesta do PDV respondendo.
    await run('Compre junto (cesta do caixa)', async () => {
      const ref = active.find((p) => p.erpProductId === 6065) || active.find((p) => p.erpProductId)
      const cesta = await this.antenorApi.getCesta(ref!.erpProductId!, 6)
      // A tarefa da cesta roda 23:30; se falhar, a API segue servindo a versao
      // anterior sem erro -- so a idade denuncia (sugestao do ORQ-API, 28/09).
      const hours = cesta.geradoEm ? (Date.now() - new Date(cesta.geradoEm).getTime()) / 3_600_000 : Infinity
      const fresh = hours < 26
      return {
        ok: (cesta.itens || []).length > 0 && fresh,
        detail: `versão ${cesta.versao} gerada há ${Number.isFinite(hours) ? Math.round(hours) + ' h' : '?'}${fresh ? '' : ' (DESATUALIZADA)'}, ${cesta.itens?.length ?? 0} sugestões para ${ref!.name}`,
      }
    })

    // 26/12: a chave do Resend tinha morrido e ninguem recebia o e-mail de senha.
    await run('E-mail do site (código para entrar)', () => this.email.checkKey())

    // 8) Foto: produto a venda sem nenhuma imagem (mostra "sem foto").
    await run(PHOTO_CHECK, () => this.photoCheck())

    this.last = { at: new Date().toISOString(), results }
    return results
  }

  /**
   * Ultimo check-up; sem nenhum desde o boot, roda agora (sem Telegram). A linha
   * de fotos e recalculada na hora: o check-up roda as 6h30 e quem sobe foto
   * durante o dia via o numero da manha (216 na Visao geral x 195 em Produtos).
   */
  async getLast() {
    if (!this.last) await this.runChecks()
    const photo = await this.photoCheck().catch(() => null)
    if (!this.last || !photo) return this.last
    return { ...this.last, results: this.last.results.map((r) => (r.name === PHOTO_CHECK ? { name: PHOTO_CHECK, ...photo } : r)) }
  }

  /** Mesmo universo da tela Produtos: vendavel e com departamento (no site). Informativo, nao marca falha. */
  private async photoCheck() {
    const [products, mapped] = await Promise.all([
      this.prisma.product.findMany({ where: { active: true, syncOption: { not: 'NUNCA' } }, select: { ean: true, name: true, active: true, syncOption: true, stock: true } }),
      this.prisma.productCategoryMapping.findMany({ select: { ean: true } }),
    ])
    const categorized = new Set(mapped.map((m) => m.ean))
    const onSite = products.filter((p) => isProductSellable(p) && categorized.has(p.ean))
    const withPhoto = eansWithPhoto()
    const noPhoto = onSite.filter((p) => !withPhoto.has(p.ean))
    return { ok: true, detail: noPhoto.length ? `${noPhoto.length} de ${onSite.length} no site (ex.: ${sample(noPhoto.map((p) => p.name))})` : 'todos com foto' }
  }

  /**
   * Texto do Telegram. Quem le e o dono, no celular, geralmente de manha: cumprimenta
   * pela hora de Sao Paulo, diz de cara se esta tudo certo ou o que precisa de olhar, e
   * poe os problemas antes do que esta em ordem. `now` existe so para o teste fixar a hora.
   */
  format(results: CheckResult[], now: Date = new Date()) {
    const failures = results.filter((r) => !r.ok)
    const good = results.filter((r) => r.ok)
    const today = now.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(now))
    const [hi, icon] = hour >= 5 && hour < 12 ? ['Bom dia', '☀️'] : hour >= 12 && hour < 18 ? ['Boa tarde', '🌤️'] : ['Boa noite', '🌙']

    if (failures.length === 0) {
      return [`${icon} ${hi}! Check-up de ${today}: está tudo certo com a loja. 🎉`, '', ...good.map((r) => `✅ ${r.name}: ${r.detail}`)].join('\n')
    }
    const n = failures.length
    return [
      `${icon} ${hi}! Check-up de ${today}: ${n === 1 ? 'tem 1 coisa' : `tem ${n} coisas`} para a gente olhar. 👀`,
      '',
      ...failures.map((r) => `❌ ${r.name}: ${r.detail}`),
      ...(good.length ? ['', 'O resto está em ordem:', ...good.map((r) => `✅ ${r.name}: ${r.detail}`)] : []),
    ].join('\n')
  }

}
