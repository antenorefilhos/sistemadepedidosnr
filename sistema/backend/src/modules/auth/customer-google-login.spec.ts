import * as bcrypt from 'bcrypt'
import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common'
import { AuthService } from './auth.service'
import { GoogleIdentityService } from './google-identity.service'

const CPF = '52998224725'
const WHATS = '21900000000'
const gmail = { sub: 'g-1', email: 'ana@gmail.com', name: 'Ana Souza', ownsEmail: true }
const externo = { sub: 'g-2', email: 'ana@outro.com', name: 'Ana Souza', ownsEmail: false }

const conta = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Ana', email: 'ana@gmail.com', cpf: CPF, whatsapp: WHATS, password: null, googleId: null, blocked: false, tokenVersion: 0, ...over,
})

function build(google: typeof gmail, banco: { porGoogle?: unknown; porEmail?: unknown; porDados?: unknown[] } = {}, bloqueio: unknown = null) {
  const customer = {
    findUnique: jest.fn(({ where }: { where: { googleId?: string } }) => Promise.resolve((where.googleId ? banco.porGoogle : banco.porEmail) ?? null)),
    findMany: jest.fn().mockResolvedValue(banco.porDados ?? []),
    update: jest.fn(({ data }: { data: object }) => Promise.resolve({ ...((banco.porEmail ?? banco.porDados?.[0]) as object), ...data })),
    create: jest.fn(({ data }: { data: object }) => Promise.resolve({ ...conta(), ...data, id: 'novo' })),
  }
  const fraud = { blockedReason: jest.fn().mockResolvedValue(bloqueio), logEvent: jest.fn(), recordSignals: jest.fn().mockResolvedValue(null) }
  const service = new AuthService({ customer } as never, { sign: () => 'token' } as never, {} as never, fraud as never, { verify: jest.fn().mockResolvedValue(google) } as never)
  return { service, customer }
}

describe('Entrar com Google', () => {
  it('conta já ligada entra direto', async () => {
    const { service, customer } = build(gmail, { porGoogle: conta({ googleId: 'g-1' }) })
    expect(await service.customerGoogleLogin({ credential: 'x' })).toMatchObject({ status: 'OK', access_token: 'token', user: { id: 'c1' } })
    expect(customer.update).not.toHaveBeenCalled()
  })

  it('gmail igual ao do cadastro liga e entra, mesmo com senha esquecida', async () => {
    const { service, customer } = build(gmail, { porEmail: conta({ password: 'hash' }) })
    expect(await service.customerGoogleLogin({ credential: 'x' })).toMatchObject({ status: 'OK' })
    expect(customer.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { googleId: 'g-1' } })
  })

  it('e-mail que o Google não garante pede a senha da conta', async () => {
    const password = await bcrypt.hash('certa1', 4)
    const { service, customer } = build(externo, { porEmail: conta({ email: 'ana@outro.com', password }) })
    expect(await service.customerGoogleLogin({ credential: 'x' })).toEqual({ status: 'PASSWORD_REQUIRED' })
    await expect(service.customerGoogleLogin({ credential: 'x', password: 'errada' })).rejects.toThrow('Senha incorreta.')
    expect(customer.update).not.toHaveBeenCalled()
    expect(await service.customerGoogleLogin({ credential: 'x', password: 'certa1' })).toMatchObject({ status: 'OK' })
  })

  it('primeiro acesso pede CPF e WhatsApp e depois cria a conta', async () => {
    const { service, customer } = build(gmail)
    expect(await service.customerGoogleLogin({ credential: 'x' })).toEqual({ status: 'NEEDS_PROFILE', name: 'Ana Souza', email: 'ana@gmail.com' })
    expect(customer.create).not.toHaveBeenCalled()
    await service.customerGoogleLogin({ credential: 'x', cpf: '529.982.247-25', whatsapp: '(21) 90000-0000' })
    expect(customer.create).toHaveBeenCalledWith({ data: expect.objectContaining({ cpf: CPF, whatsapp: WHATS, googleId: 'g-1', email: 'ana@gmail.com' }) })
  })

  it('CPF de conta com senha: só liga com a senha dela', async () => {
    const { service, customer } = build(gmail, { porDados: [conta({ email: 'outra@x.com', password: 'hash' })] })
    expect(await service.customerGoogleLogin({ credential: 'x', cpf: CPF, whatsapp: WHATS })).toEqual({ status: 'PASSWORD_REQUIRED' })
    expect(customer.update).not.toHaveBeenCalled()
  })

  it('convidado sem senha: exige CPF e WhatsApp iguais', async () => {
    const guest = conta({ email: null })
    const certo = build(gmail, { porDados: [guest] })
    expect(await certo.service.customerGoogleLogin({ credential: 'x', cpf: CPF, whatsapp: WHATS })).toMatchObject({ status: 'OK' })
    expect(certo.customer.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { googleId: 'g-1', email: 'ana@gmail.com' } })
    const soCpf = build(gmail, { porDados: [guest] })
    await expect(soCpf.service.customerGoogleLogin({ credential: 'x', cpf: CPF, whatsapp: '21911112222' })).rejects.toThrow(ConflictException)
    expect(soCpf.customer.update).not.toHaveBeenCalled()
  })

  it('conta suspensa ou dado bloqueado no antifraude não entra', async () => {
    const suspensa = build(gmail, { porEmail: conta({ blocked: true }) })
    await expect(suspensa.service.customerGoogleLogin({ credential: 'x' })).rejects.toThrow(ForbiddenException)
    expect(suspensa.customer.update).not.toHaveBeenCalled()
    const aparelho = build(gmail, {}, { kind: 'DEVICE', value: 'd', reason: 'x' })
    await expect(aparelho.service.customerGoogleLogin({ credential: 'x', cpf: CPF, whatsapp: WHATS })).rejects.toThrow(ForbiddenException)
    expect(aparelho.customer.create).not.toHaveBeenCalled()
  })
})

describe('GoogleIdentityService', () => {
  const antes = process.env.GOOGLE_CLIENT_ID
  afterEach(() => {
    if (antes === undefined) delete process.env.GOOGLE_CLIENT_ID
    else process.env.GOOGLE_CLIENT_ID = antes
  })
  const comPayload = (payload: object) => {
    const service = new GoogleIdentityService()
    const verifyIdToken = jest.fn().mockResolvedValue({ getPayload: () => payload })
    ;(service as unknown as { client: unknown }).client = { verifyIdToken }
    return { service, verifyIdToken }
  }

  it('sem client id fica desligado e nem tenta conferir o token', async () => {
    delete process.env.GOOGLE_CLIENT_ID
    const { service, verifyIdToken } = comPayload({ sub: '1' })
    await expect(service.verify('x')).rejects.toThrow(ServiceUnavailableException)
    expect(verifyIdToken).not.toHaveBeenCalled()
  })

  it('só garante o dono do e-mail em gmail ou Workspace, e verificado', async () => {
    process.env.GOOGLE_CLIENT_ID = 'cid'
    const { service, verifyIdToken } = comPayload({ sub: '1', email: 'Ana@Gmail.com', email_verified: true, name: 'Ana' })
    expect(await service.verify('x')).toEqual({ sub: '1', email: 'ana@gmail.com', name: 'Ana', ownsEmail: true })
    expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 'x', audience: 'cid' })
    expect(await comPayload({ sub: '1', email: 'a@x.com', email_verified: true }).service.verify('x')).toMatchObject({ ownsEmail: false })
    expect(await comPayload({ sub: '1', email: 'a@x.com', email_verified: true, hd: 'x.com' }).service.verify('x')).toMatchObject({ ownsEmail: true })
    expect(await comPayload({ sub: '1', email: 'a@gmail.com', email_verified: false }).service.verify('x')).toMatchObject({ email: null, ownsEmail: false })
  })

  it('token recusado pela biblioteca vira 401, sem vazar o motivo', async () => {
    process.env.GOOGLE_CLIENT_ID = 'cid'
    const { service, verifyIdToken } = comPayload({})
    verifyIdToken.mockRejectedValue(new Error('Wrong recipient'))
    await expect(service.verify('x')).rejects.toThrow('Não foi possível confirmar sua conta Google')
  })
})
