import axios, { AxiosError } from 'axios'
import { EmailService } from './email.service'

const falha = (status: number, message: string) => new AxiosError(message, undefined, undefined, undefined, { status, data: { message } } as never)

describe('EmailService', () => {
  const antes = process.env.RESEND_API_KEY
  let post: jest.SpyInstance
  beforeEach(() => {
    process.env.RESEND_API_KEY = 're_teste'
    post = jest.spyOn(axios, 'post')
  })
  afterEach(() => {
    post.mockRestore()
    if (antes === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = antes
  })
  const build = () => {
    const telegram = { send: jest.fn().mockResolvedValue(true) }
    return { telegram, service: new EmailService(telegram as never) }
  }

  it('chave recusada avisa a loja no Telegram, uma vez so', async () => {
    post.mockRejectedValue(falha(401, 'API key is invalid'))
    const { service, telegram } = build()
    expect(await service.sendLoginCode('a@x.com', 'Ana', '123456')).toBe(false)
    expect(await service.sendLoginCode('a@x.com', 'Ana', '123456')).toBe(false)
    expect(telegram.send).toHaveBeenCalledTimes(1)
    expect(telegram.send.mock.calls[0][0]).toContain('API key is invalid')
    expect(telegram.send.mock.calls[0][0]).not.toContain('a@x.com')
  })

  it('endereco invalido do cliente nao dispara alerta', async () => {
    post.mockRejectedValue(falha(422, 'Invalid to'))
    const { service, telegram } = build()
    expect(await service.sendLoginCode('a@x', 'Ana', '123456')).toBe(false)
    expect(telegram.send).not.toHaveBeenCalled()
  })

  it('nome do cadastro nao injeta HTML no e-mail', async () => {
    post.mockResolvedValue({ status: 200 })
    await build().service.sendLoginCode('a@x.com', '<a/href="//mal.com">x', '123456')
    expect(post.mock.calls[0][1].html).not.toContain('<a/href')
  })

  it('check-up: 422 e chave boa, 401 e chave morta', async () => {
    const { service } = build()
    post.mockResolvedValue({ status: 422, data: { message: 'Missing `to`' } })
    expect((await service.checkKey()).ok).toBe(true)
    post.mockResolvedValue({ status: 401, data: { message: 'API key is invalid' } })
    expect((await service.checkKey()).ok).toBe(false)
  })
})
