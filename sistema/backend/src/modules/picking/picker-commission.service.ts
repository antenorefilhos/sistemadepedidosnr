import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { PrismaService } from '../../common/prisma.service'
import { winstonLogger } from '../../common/logger'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'
import { AntenorApiService } from '../integrations/antenor-api.service'
import { IntegrationModulesService } from '../integrations/integration-modules.service'
import { commissionReport, percentAt, Sale } from './picker-commission'

type Context = Partial<Pick<TenantContext, 'tenantId' | 'storeId'>>

/** Brasilia nao tem horario de verao: o mes comeca as 03:00 UTC. */
const monthStart = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1, 3))

/**
 * Comissao de quem separa (JON-290). A conta e nossa; o ERP so recebe o
 * percentual no cadastro do vendedor, e apenas com a chave geral ligada.
 */
@Injectable()
export class PickerCommissionService {
  private syncing = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly antenorApi: AntenorApiService,
    private readonly integrationModules: IntegrationModulesService,
  ) {}

  async report(month: string, context: Context) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
    if (!match) throw new BadRequestException('Informe o mês (AAAA-MM).')
    const [year, number] = [Number(match[1]), Number(match[2])]
    const settings = await this.settings(context)
    const monthFrom = monthStart(year, number)
    const from = monthFrom > settings.startsAt ? monthFrom : settings.startsAt
    const to = monthStart(year, number + 1)
    const scope = tenantStoreWhere(context)
    const [people, rates, sales] = await Promise.all([
      this.prisma.pickerPerson.findMany({ where: scope, select: { id: true, name: true, active: true, erpCode: true, erpPercent: true } }),
      this.rates(context),
      from < to ? this.sales(from, to, context) : Promise.resolve([] as Sale[]),
    ])
    const report = commissionReport({ sales, rates, people, now: new Date() })
    const byId = new Map(people.map((p) => [p.id, p]))
    return {
      month,
      enabled: settings.enabled,
      startsAt: settings.startsAt,
      defaultPercent: percentAt(rates, null, new Date()),
      ...report,
      people: report.people.map((row) => {
        const person = byId.get(row.personId)
        const target = settings.enabled ? row.percent : 0
        return { ...row, erpCode: person?.erpCode ?? null, erpPending: Boolean(person?.erpCode && Number(person.erpPercent) !== target) }
      }),
    }
  }

  /** Uma venda por pedido faturado; a data e a do primeiro cupom e o valor, o da ultima conferencia. */
  private async sales(from: Date, to: Date, context: Context): Promise<Sale[]> {
    const tenantId = context.tenantId || DEFAULT_TENANT_ID
    const storeId = context.storeId || DEFAULT_STORE_ID
    return this.prisma.$queryRaw<Sale[]>`
      SELECT o.id AS "orderId", o."erpDav" AS dav, i.at, r.value, t."pickerPersonId" AS "personId", t."pickerName" AS name
      FROM (
        SELECT "orderId", min("createdAt") AS at FROM order_events WHERE type = 'order.invoiced' GROUP BY "orderId"
      ) i
      JOIN orders o ON o.id = i."orderId"
      LEFT JOIN picking_tasks t ON t."orderId" = o.id
      LEFT JOIN LATERAL (
        SELECT (e.payload->'pagamento'->>'valorCupom')::float AS value
        FROM order_events e
        WHERE e."orderId" = o.id AND e.type IN ('order.invoice_reconciled', 'order.invoice_diverged')
        ORDER BY e."createdAt" DESC LIMIT 1
      ) r ON true
      WHERE i.at >= ${from} AND i.at < ${to}
        AND o."tenantId" = ${tenantId} AND o."storeId" = ${storeId}
        AND o.status NOT IN ('CANCELLED', 'REFUNDED')
        AND NOT EXISTS (SELECT 1 FROM order_events c WHERE c."orderId" = o.id AND c.type = 'order.cancelled_in_erp')
      ORDER BY i.at DESC`
  }

  /** `personId` vazio muda todos, inclusive quem entrar depois. Vale daqui para a frente. */
  async setPercent(percent: number, personId: string | undefined, context: Context) {
    if (personId) {
      const person = await this.prisma.pickerPerson.findFirst({ where: { id: personId, ...tenantStoreWhere(context) }, select: { id: true } })
      if (!person) throw new NotFoundException('Separador não encontrado.')
    }
    const owner = { tenantId: context.tenantId || DEFAULT_TENANT_ID, storeId: context.storeId || DEFAULT_STORE_ID }
    await this.prisma.pickerCommissionRate.create({ data: { ...owner, personId: personId || null, percent: Math.round(percent * 100) / 100 } })
    await this.syncErp()
  }

  async setEnabled(enabled: boolean, context: Context) {
    const owner = { tenantId: context.tenantId || DEFAULT_TENANT_ID, storeId: context.storeId || DEFAULT_STORE_ID }
    await this.prisma.pickerCommissionSettings.upsert({ where: { tenantId_storeId: owner }, create: { ...owner, enabled }, update: { enabled } })
    await this.syncErp()
  }

  /**
   * Leva ao ERP o percentual de cada vendedor (0 com a chave desligada). So
   * chama quando muda; com o ERP fora, para e tenta de novo na proxima rodada.
   */
  @Cron('0 5-59/10 * * * *', { name: 'picker-commission-erp' })
  async syncErp(): Promise<void> {
    if (this.syncing || !(await this.integrationModules.isEnabled('antenorapi'))) return
    this.syncing = true
    try {
      const people = await this.prisma.pickerPerson.findMany({ where: { erpCode: { not: null } }, select: { id: true, tenantId: true, storeId: true, erpCode: true, erpPercent: true } })
      for (const p of people) {
        const settings = await this.settings(p)
        const target = settings.enabled ? percentAt(await this.rates(p), p.id, new Date()) : 0
        if (Number(p.erpPercent) === target) continue
        await this.antenorApi.setSellerCommission(p.erpCode!, target)
        await this.prisma.pickerPerson.update({ where: { id: p.id }, data: { erpPercent: target } })
      }
    } catch (error) {
      winstonLogger.warn('comissao_erp_falhou', { motivo: error instanceof Error ? error.message : String(error) })
    } finally {
      this.syncing = false
    }
  }

  private async settings(context: Context) {
    const row = await this.prisma.pickerCommissionSettings.findFirst({ where: tenantStoreWhere(context) })
    return { enabled: row?.enabled ?? false, startsAt: row?.startsAt ?? monthStart(2027, 1) }
  }

  private async rates(context: Context) {
    const rows = await this.prisma.pickerCommissionRate.findMany({ where: tenantStoreWhere(context), select: { personId: true, percent: true, since: true } })
    return rows.map((r) => ({ ...r, percent: Number(r.percent) }))
  }
}
