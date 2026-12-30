import { ArgumentMetadata, ValidationPipe } from '@nestjs/common'
import { IdentifyPickerDto } from './dto/picking.dto'
import { PickerPeopleService } from './picker-people.service'

const table = { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() }
const ensureSeller = jest.fn()
const isEnabled = jest.fn()
const service = new PickerPeopleService({ pickerPerson: table } as any, { ensureSeller } as any, { isEnabled } as any)
const ctx = { tenantId: 't', storeId: 's' }

describe('PickerPeopleService', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    table.create.mockImplementation(({ data }) => Promise.resolve({ id: 'novo', active: true, ...data }))
    table.update.mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data }))
  })

  it('inclui com o nome limpo', async () => {
    await service.create('  Ana   Lima ', ctx)
    expect(table.create).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'Ana Lima', erpCode: null, tenantId: 't', storeId: 's' } }))
    expect(ensureSeller).not.toHaveBeenCalled()
  })

  describe('vendedor no ERP (JON-290)', () => {
    beforeEach(() => isEnabled.mockResolvedValue(true))

    it('pessoa nova nasce com o codigo do ERP', async () => {
      ensureSeller.mockResolvedValue({ codigo: 11, nome: 'Rita', criado: true, ativo: true })
      expect(await service.create('Rita', ctx)).toMatchObject({ name: 'Rita', erpCode: 11, notice: null })
    })

    it('nome que ja existia no ERP: liga e avisa; se o codigo ja e de outra pessoa, recusa', async () => {
      ensureSeller.mockResolvedValue({ codigo: 2, nome: 'AMANDA', criado: false, ativo: true })
      expect(await service.create('Amanda', ctx)).toMatchObject({ erpCode: 2, notice: expect.stringContaining('Já existia') })
      table.create.mockClear()
      table.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: 'Amanda' })
      await expect(service.create('Amânda', ctx)).rejects.toThrow('já é de Amanda')
      expect(table.create).not.toHaveBeenCalled()
    })

    it('ERP fora: cadastra sem codigo e avisa; nome recusado nao cadastra', async () => {
      ensureSeller.mockRejectedValueOnce(new Error('timeout'))
      expect(await service.create('Rita', ctx)).toMatchObject({ erpCode: null, notice: expect.stringContaining('não respondeu') })
      table.create.mockClear()
      ensureSeller.mockRejectedValueOnce(Object.assign(new Error('400'), { response: { status: 400 } }))
      await expect(service.create('Rita #1', ctx)).rejects.toThrow('não aceita este nome')
      expect(table.create).not.toHaveBeenCalled()
    })

    it('inativo no ERP nao vira codigo', async () => {
      ensureSeller.mockResolvedValue({ codigo: 9, nome: 'RITA', criado: false, ativo: false })
      expect(await service.create('Rita', ctx)).toMatchObject({ erpCode: null, notice: expect.stringContaining('inativo') })
    })

    it('tentar de novo grava o codigo; quem ja tem nao chama o ERP', async () => {
      ensureSeller.mockResolvedValue({ codigo: 12, nome: 'RITA', criado: true, ativo: true })
      table.findFirst.mockResolvedValueOnce({ id: 'p1', name: 'Rita', erpCode: null }).mockResolvedValueOnce(null)
      await service.createSeller('p1', ctx)
      expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ data: { erpCode: 12 } }))
      ensureSeller.mockClear()
      table.findFirst.mockResolvedValueOnce({ id: 'p1', name: 'Rita', erpCode: 12 })
      await service.createSeller('p1', ctx)
      expect(ensureSeller).not.toHaveBeenCalled()
    })
  })

  it('renomear avisa que o ERP continua com o nome antigo', async () => {
    table.findFirst.mockResolvedValueOnce({ id: 'p1', name: 'Bia', erpCode: 3 })
    table.update.mockResolvedValueOnce({ id: 'p1', name: 'Bia Souza', erpCode: 3 })
    expect((await service.update('p1', { name: 'Bia Souza' }, ctx)).notice).toContain('nome antigo')
  })

  it('nao aceita nome vazio nem repetido, e avisa quando o repetido esta oculto', async () => {
    await expect(service.create(' ', ctx)).rejects.toThrow('Escreva o nome')
    table.findFirst.mockResolvedValueOnce({ active: true })
    await expect(service.create('ana', ctx)).rejects.toThrow('Já existe "ana"')
    table.findFirst.mockResolvedValueOnce({ active: false })
    await expect(service.create('ana', ctx)).rejects.toThrow('está oculto')
    expect(table.create).not.toHaveBeenCalled()
  })

  it('ocultar nao mexe no nome', async () => {
    table.findFirst.mockResolvedValueOnce({ id: 'p1' })
    await service.update('p1', { active: false }, ctx)
    expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'p1' }, data: { name: undefined, active: false, erpCode: undefined, erpPercent: undefined } }))
  })

  it('codigo do ERP nao se repete entre pessoas, e null apaga', async () => {
    table.findFirst.mockResolvedValueOnce({ id: 'p1' }).mockResolvedValueOnce({ name: 'Bia' })
    await expect(service.update('p1', { erpCode: 2 }, ctx)).rejects.toThrow('O código 2 já é de Bia')
    table.findFirst.mockResolvedValueOnce({ id: 'p1' })
    await service.update('p1', { erpCode: null }, ctx)
    expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ erpCode: null }) }))
  })

  it('nao apaga nome de outra loja', async () => {
    table.findFirst.mockResolvedValueOnce(null)
    await expect(service.remove('p9', ctx)).rejects.toThrow('não encontrado')
    expect(table.delete).not.toHaveBeenCalled()
  })

  it('nome oculto ou apagado nao identifica ninguem', async () => {
    table.findFirst.mockResolvedValueOnce(null)
    await expect(service.findActive('p1', ctx)).rejects.toThrow('não está mais na lista')
  })

  // O app aberto na versao anterior inicia a separacao sem corpo na requisicao.
  it('inicio sem corpo continua aceito', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
    const meta: ArgumentMetadata = { type: 'body', metatype: IdentifyPickerDto }
    const dto = (await pipe.transform(undefined, meta)) as IdentifyPickerDto | undefined
    expect(dto?.personId).toBeUndefined()
  })
})
