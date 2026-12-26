import { AuthService } from './auth.service'
import { CustomerLoginCodeService } from './customer-login-code.service'
import { maskEmail } from '../../common/customer-email'

type Row = { id: string; customerId: string; codeHash: string; attempts: number; expiresAt: Date; usedAt: Date | null; createdAt: Date }
const cliente = { id: 'c1', name: 'Ana Souza', email: 'fabiola@gmail.com', cpf: '52998224725', whatsapp: '21900000000', blocked: false, tokenVersion: 0 }

function build(customer: Record<string, unknown> | null = cliente, emailOk = true) {
  const rows: Row[] = []
  const customerLoginCode = {
    findMany: jest.fn(async ({ where }) => rows.filter((r) => r.createdAt > where.createdAt.gt).reverse()),
    findFirst: jest.fn(async () => (rows.length ? { ...rows[rows.length - 1] } : null)),
    create: jest.fn(async ({ data }) => {
      const row = { id: `r${rows.length}`, attempts: 0, usedAt: null, createdAt: new Date(), ...data } as Row
      rows.push(row)
      return row
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const i = rows.findIndex((r) => r.id === where.id)
      if (i >= 0) rows.splice(i, 1)
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      const r = rows.find((x) => x.id === where.id)
      if (!r || r.usedAt || (where.expiresAt && r.expiresAt <= where.expiresAt.gt) || (where.attempts && r.attempts >= where.attempts.lt)) return { count: 0 }
      if (data.attempts) r.attempts += 1
      if (data.usedAt) r.usedAt = data.usedAt
      return { count: 1 }
    }),
  }
  const update = jest.fn().mockResolvedValue({})
  const prisma = { customerLoginCode, customer: { findUnique: jest.fn().mockResolvedValue(customer), findFirst: jest.fn().mockResolvedValue(customer), update } }
  const email = { sendLoginCode: jest.fn().mockResolvedValue(emailOk) }
  const auth = new AuthService(prisma as never, { sign: () => 'token' } as never, {} as never)
  const service = new CustomerLoginCodeService(prisma as never, auth, email as never)
  const lastCode = () => email.sendLoginCode.mock.calls.at(-1)![2] as string
  const wrong = () => (lastCode() === '000000' ? '111111' : '000000')
  /** Finge que os envios foram ha mais tempo. */
  const age = (ms: number) => rows.forEach((r) => (r.createdAt = new Date(r.createdAt.getTime() - ms)))
  return { service, rows, email, update, lastCode, wrong, age }
}

describe('Entrar com codigo por e-mail', () => {
  it('manda 6 numeros, mostra o e-mail mascarado e nao guarda o codigo', async () => {
    const t = build()
    expect(await t.service.request('529.982.247-25')).toEqual({ status: 'SENT', email: 'fa•••@gmail.com' })
    expect(t.lastCode()).toMatch(/^\d{6}$/)
    expect(JSON.stringify(t.rows)).not.toContain(t.lastCode())
  })

  it('diz quando nao ha conta, nao ha e-mail de verdade ou o envio falhou', async () => {
    expect(await build(null).service.request('x@y.com')).toEqual({ status: 'NOT_FOUND' })
    for (const email of [null, 'guest.21900000000@checkout.local']) {
      const t = build({ ...cliente, email })
      expect(await t.service.request('21900000000')).toEqual({ status: 'NO_EMAIL' })
      expect(t.email.sendLoginCode).not.toHaveBeenCalled()
    }
    const down = build(cliente, false)
    expect(await down.service.request('x@y.com')).toEqual({ status: 'EMAIL_DOWN' })
    expect(down.rows).toHaveLength(0) // nao gasta o limite do cliente
  })

  it('codigo certo entra uma vez so e libera criar a senha', async () => {
    const t = build()
    await t.service.request('x@y.com')
    const session = await t.service.verify('x@y.com', t.lastCode())
    expect(session).toMatchObject({ access_token: 'token', user: { id: 'c1' }, passwordToken: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(JSON.stringify(t.update.mock.calls)).not.toContain(session.passwordToken)
    await expect(t.service.verify('x@y.com', t.lastCode())).rejects.toThrow('não vale mais')
  })

  it('5 palpites errados matam o codigo, mesmo com o certo depois', async () => {
    const t = build()
    await t.service.request('x@y.com')
    for (let i = 0; i < 5; i++) await expect(t.service.verify('x@y.com', t.wrong())).rejects.toThrow('errado ou vencido')
    await expect(t.service.verify('x@y.com', t.lastCode())).rejects.toThrow('não vale mais')
  })

  it('codigo vencido nao entra', async () => {
    const t = build()
    await t.service.request('x@y.com')
    t.rows[0].expiresAt = new Date(Date.now() - 1)
    await expect(t.service.verify('x@y.com', t.lastCode())).rejects.toThrow('não vale mais')
  })

  it('toque repetido nao manda outro; no maximo 5 por hora', async () => {
    const t = build()
    await t.service.request('x@y.com')
    await t.service.request('x@y.com')
    expect(t.email.sendLoginCode).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 4; i++) {
      t.age(60_000)
      await t.service.request('x@y.com')
    }
    t.age(60_000)
    await expect(t.service.request('x@y.com')).rejects.toThrow('vários códigos')
    expect(t.email.sendLoginCode).toHaveBeenCalledTimes(5)
  })

  it('so o ultimo codigo vale', async () => {
    const t = build()
    await t.service.request('x@y.com')
    const first = t.lastCode()
    t.age(60_000)
    await t.service.request('x@y.com')
    if (first !== t.lastCode()) await expect(t.service.verify('x@y.com', first)).rejects.toThrow('errado ou vencido')
    expect(await t.service.verify('x@y.com', t.lastCode())).toMatchObject({ access_token: 'token' })
  })

  it('conta suspensa nao entra nem com o codigo certo', async () => {
    const t = build({ ...cliente, blocked: true })
    await t.service.request('x@y.com')
    await expect(t.service.verify('x@y.com', t.lastCode())).rejects.toThrow('suspensa')
    expect(t.update).not.toHaveBeenCalled()
  })

  it('mascara o e-mail sem revelar o nome inteiro', () => {
    expect(maskEmail('ab@x.com')).toBe('a•••@x.com')
    expect(maskEmail('a@x.com')).toBe('a•••@x.com')
  })
})
