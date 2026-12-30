import { ArgumentMetadata, ValidationPipe } from '@nestjs/common'
import { IdentifyPickerDto } from './dto/picking.dto'
import { PickerPeopleService } from './picker-people.service'

const table = { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() }
const service = new PickerPeopleService({ pickerPerson: table } as any)
const ctx = { tenantId: 't', storeId: 's' }

describe('PickerPeopleService', () => {
  beforeEach(() => jest.resetAllMocks())

  it('inclui com o nome limpo', async () => {
    await service.create('  Ana   Lima ', ctx)
    expect(table.create).toHaveBeenCalledWith(expect.objectContaining({ data: { name: 'Ana Lima', tenantId: 't', storeId: 's' } }))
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
    expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'p1' }, data: { name: undefined, active: false, erpCode: undefined } }))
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
