import { AxiosError } from 'axios'
import { brtDatePlus, dayAfter, motivoDaRecusa } from './return-to-site'

const axiosError = (status: number, data: unknown) =>
  new AxiosError('falhou', 'ERR_BAD_REQUEST', undefined, undefined, { status, data } as never)

describe('voltar ao site: datas e recusas', () => {
  describe('brtDatePlus', () => {
    it('conta o dia de Brasilia, nao o de UTC (22h de Brasilia ja e o dia seguinte em UTC)', () => {
      // 02/12/2026 22:30 BRT = 03/12 01:30 UTC
      expect(brtDatePlus(30, new Date('2026-12-03T01:30:00Z'))).toBe('2027-01-01')
      expect(brtDatePlus(0, new Date('2026-12-03T01:30:00Z'))).toBe('2026-12-02')
    })

    it('vira o mes e o ano', () => {
      expect(brtDatePlus(90, new Date('2026-12-02T15:00:00Z'))).toBe('2027-03-02')
    })
  })

  describe('dayAfter', () => {
    it('a regra normal volta no dia seguinte ao ultimo dia', () => {
      expect(dayAfter('2027-01-01')).toBe('2027-01-02')
      expect(dayAfter('2026-12-31')).toBe('2027-01-01')
      expect(dayAfter('2028-02-28')).toBe('2028-02-29')
    })
  })

  describe('motivoDaRecusa', () => {
    it('devolve a mensagem da API quando e uma recusa de negocio', () => {
      expect(motivoDaRecusa(axiosError(422, { ok: false, codigo: 'INATIVO_ERP', mensagem: 'Produto inativo no ERP.' }))).toBe('Produto inativo no ERP.')
    })

    it('sem mensagem, cai no codigo', () => {
      expect(motivoDaRecusa(axiosError(422, { ok: false, codigo: 'SEM_PRECO' }))).toBe('A API recusou: SEM_PRECO.')
    })

    it('chave errada, permissao e 5xx nao sao recusa de negocio', () => {
      expect(motivoDaRecusa(axiosError(401, { mensagem: 'x' }))).toBeNull()
      expect(motivoDaRecusa(axiosError(403, { mensagem: 'x' }))).toBeNull()
      expect(motivoDaRecusa(axiosError(500, { mensagem: 'x' }))).toBeNull()
      expect(motivoDaRecusa(new Error('timeout'))).toBeNull()
    })
  })
})
