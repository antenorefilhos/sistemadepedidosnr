import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import type { AxiosError } from 'axios'
import { winstonLogger } from '../../common/logger'
import { PrismaService } from '../../common/prisma.service'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'
import { AntenorApiService } from '../integrations/antenor-api.service'
import { IntegrationModulesService } from '../integrations/integration-modules.service'

type Context = Partial<Pick<TenantContext, 'tenantId' | 'storeId'>>

const PUBLIC = { id: true, name: true } as const
const ADMIN = { ...PUBLIC, active: true, erpCode: true } as const
const cleanName = (name: string) => String(name || '').trim().replace(/\s+/g, ' ')

/** Nomes que o app de separacao mostra em "Quem vai separar?" (30/12/2026). */
@Injectable()
export class PickerPeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly antenorApi: AntenorApiService,
    private readonly integrationModules: IntegrationModulesService,
  ) {}

  listActive(context: Context) {
    return this.prisma.pickerPerson.findMany({ where: { ...tenantStoreWhere(context), active: true }, select: PUBLIC, orderBy: { name: 'asc' } })
  }

  list(context: Context) {
    return this.prisma.pickerPerson.findMany({ where: tenantStoreWhere(context), select: ADMIN, orderBy: [{ active: 'desc' }, { name: 'asc' }] })
  }

  async findActive(id: string, context: Context) {
    const person = await this.prisma.pickerPerson.findFirst({ where: { id, active: true, ...tenantStoreWhere(context) }, select: PUBLIC })
    if (!person) throw new BadRequestException('Este nome não está mais na lista. Abra o pedido de novo e escolha outro.')
    return person
  }

  async create(rawName: string, context: Context) {
    const name = await this.availableName(rawName, context)
    const { erpCode, notice } = await this.sellerFor(name, context)
    const person = await this.prisma.pickerPerson.create({
      data: { name, erpCode, tenantId: context.tenantId || DEFAULT_TENANT_ID, storeId: context.storeId || DEFAULT_STORE_ID },
      select: ADMIN,
    })
    return { ...person, notice }
  }

  /** Quem ficou sem codigo (ERP fora na hora do cadastro) tenta de novo por aqui. */
  async createSeller(id: string, context: Context) {
    const found = await this.prisma.pickerPerson.findFirst({ where: { id, ...tenantStoreWhere(context) }, select: ADMIN })
    if (!found) throw new NotFoundException('Separador não encontrado.')
    if (found.erpCode) return { ...found, notice: null }
    const { erpCode, notice } = await this.sellerFor(found.name, context)
    const person = erpCode ? await this.prisma.pickerPerson.update({ where: { id }, data: { erpCode }, select: ADMIN }) : found
    return { ...person, notice }
  }

  /**
   * Codigo de vendedor da pessoa no ERP (JON-290). ERP fora nao impede o
   * cadastro: a separacao funciona sem codigo, so o nome nao aparece la.
   */
  private async sellerFor(name: string, context: Context): Promise<{ erpCode: number | null; notice: string | null }> {
    if (!(await this.integrationModules.isEnabled('antenorapi'))) return { erpCode: null, notice: null }
    let seller: Awaited<ReturnType<AntenorApiService['ensureSeller']>>
    try {
      seller = await this.antenorApi.ensureSeller(name)
    } catch (error) {
      const status = (error as AxiosError)?.response?.status
      if (status === 400) throw new BadRequestException('O Solidcon não aceita este nome. Use só letras, sem símbolos.')
      winstonLogger.warn('vendedor_erp_falhou', { status: status ?? null, motivo: error instanceof Error ? error.message : String(error) })
      return { erpCode: null, notice: `${name} já pode separar, mas o Solidcon não respondeu e o nome ainda não vai aparecer lá. Toque em "Criar no Solidcon" daqui a pouco.` }
    }
    if (!Number.isInteger(seller?.codigo)) return { erpCode: null, notice: `${name} já pode separar, mas o Solidcon não devolveu o código. Tente "Criar no Solidcon" daqui a pouco.` }
    const owner = await this.prisma.pickerPerson.findFirst({ where: { ...tenantStoreWhere(context), erpCode: seller.codigo }, select: { name: true } })
    if (owner) throw new BadRequestException(`No Solidcon este nome já é de ${owner.name}. Use um nome diferente, com sobrenome ou inicial.`)
    if (!seller.ativo) return { erpCode: null, notice: `${name} existe no Solidcon, mas está inativo lá. Para o nome aparecer no pedido, reative o vendedor ${seller.codigo} no Solidcon.` }
    return {
      erpCode: seller.codigo,
      notice: seller.criado ? null : `Já existia o vendedor "${seller.nome}" (${seller.codigo}) no Solidcon, e o cadastro ficou ligado a ele. Se for outra pessoa, apague e inclua com um nome diferente.`,
    }
  }

  async update(id: string, data: { name?: string; active?: boolean; erpCode?: number | null }, context: Context) {
    const before = await this.assertExists(id, context)
    const name = data.name === undefined ? undefined : await this.availableName(data.name, context, id)
    if (data.erpCode) {
      const other = await this.prisma.pickerPerson.findFirst({ where: { ...tenantStoreWhere(context), erpCode: data.erpCode, id: { not: id } }, select: { name: true } })
      if (other) throw new BadRequestException(`O código ${data.erpCode} já é de ${other.name}.`)
    }
    // Outro codigo e outro vendedor no ERP: o percentual confirmado era do anterior.
    const erpPercent = data.erpCode !== undefined && data.erpCode !== before.erpCode ? 0 : undefined
    const person = await this.prisma.pickerPerson.update({ where: { id }, data: { name, active: data.active, erpCode: data.erpCode, erpPercent }, select: ADMIN })
    // A API nao renomeia vendedor: sem avisar, os dois nomes ficariam diferentes calados.
    const renamed = name !== undefined && name !== before.name && person?.erpCode && person.erpCode === before.erpCode
    return { ...person, notice: renamed ? `No Solidcon o vendedor ${person.erpCode} continua com o nome antigo. Se quiser igual, mude lá também.` : null }
  }

  /** O pedido guarda a copia do nome, entao apagar nao mexe no que ja foi separado. */
  async remove(id: string, context: Context) {
    await this.assertExists(id, context)
    await this.prisma.pickerPerson.delete({ where: { id } })
    return { id }
  }

  private async assertExists(id: string, context: Context) {
    const found = await this.prisma.pickerPerson.findFirst({ where: { id, ...tenantStoreWhere(context) }, select: ADMIN })
    if (!found) throw new NotFoundException('Separador não encontrado.')
    return found
  }

  /** Dois nomes iguais na tela do app nao dao para distinguir. */
  private async availableName(rawName: string, context: Context, ignoreId?: string) {
    const name = cleanName(rawName)
    if (name.length < 2) throw new BadRequestException('Escreva o nome de quem separa.')
    const same = await this.prisma.pickerPerson.findFirst({
      where: { ...tenantStoreWhere(context), name: { equals: name, mode: 'insensitive' }, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
      select: { active: true },
    })
    if (same) throw new BadRequestException(same.active ? `Já existe "${name}" na lista. Use um sobrenome ou apelido.` : `"${name}" já existe e está oculto. É só mostrar de novo.`)
    return name
  }
}
