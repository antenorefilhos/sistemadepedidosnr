import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../../common/prisma.service'
import { DEFAULT_STORE_ID, DEFAULT_TENANT_ID } from '../../common/tenant/tenant.constants'
import { TenantContext, tenantStoreWhere } from '../../common/tenant/tenant-context'

type Context = Partial<Pick<TenantContext, 'tenantId' | 'storeId'>>

const PUBLIC = { id: true, name: true } as const
const ADMIN = { ...PUBLIC, active: true, erpCode: true } as const
const cleanName = (name: string) => String(name || '').trim().replace(/\s+/g, ' ')

/** Nomes que o app de separacao mostra em "Quem vai separar?" (30/12/2026). */
@Injectable()
export class PickerPeopleService {
  constructor(private readonly prisma: PrismaService) {}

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
    return this.prisma.pickerPerson.create({
      data: { name, tenantId: context.tenantId || DEFAULT_TENANT_ID, storeId: context.storeId || DEFAULT_STORE_ID },
      select: ADMIN,
    })
  }

  async update(id: string, data: { name?: string; active?: boolean; erpCode?: number | null }, context: Context) {
    await this.assertExists(id, context)
    const name = data.name === undefined ? undefined : await this.availableName(data.name, context, id)
    if (data.erpCode) {
      const other = await this.prisma.pickerPerson.findFirst({ where: { ...tenantStoreWhere(context), erpCode: data.erpCode, id: { not: id } }, select: { name: true } })
      if (other) throw new BadRequestException(`O código ${data.erpCode} já é de ${other.name}.`)
    }
    return this.prisma.pickerPerson.update({ where: { id }, data: { name, active: data.active, erpCode: data.erpCode }, select: ADMIN })
  }

  /** O pedido guarda a copia do nome, entao apagar nao mexe no que ja foi separado. */
  async remove(id: string, context: Context) {
    await this.assertExists(id, context)
    await this.prisma.pickerPerson.delete({ where: { id } })
    return { id }
  }

  private async assertExists(id: string, context: Context) {
    const found = await this.prisma.pickerPerson.findFirst({ where: { id, ...tenantStoreWhere(context) }, select: { id: true } })
    if (!found) throw new NotFoundException('Separador não encontrado.')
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
