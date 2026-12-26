import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common'
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { PrismaService } from '../../common/prisma.service'
import { maskEmail, realEmail } from '../../common/customer-email'
import { resolveJwtSecret } from '../../common/security/jwt-secret'
import { EmailService } from '../notifications/email.service'
import type { DeviceContext } from '../fraud/fraud.util'
import { AuthService } from './auth.service'

const MINUTE = 60_000
export const CODE_TTL_MS = 15 * MINUTE
const MAX_ATTEMPTS = 5
const MAX_CODES_PER_HOUR = 5
/** Toque repetido no botao: o codigo que acabou de sair continua valendo. */
const RESEND_AFTER_MS = 45_000

const INVALID = 'Código errado ou vencido. Confira os números ou peça outro.'

/**
 * Entrar com codigo de 6 numeros por e-mail (26/12/2026), no lugar do link de
 * "esqueci a senha": o cliente nao sai da tela e nao precisa inventar senha.
 *
 * Seis numeros sao poucos, entao quem protege e o limite: 5 palpites por
 * codigo, 5 codigos por hora por conta (vale mesmo trocando de IP) e 15 min.
 *
 * Diferente do link antigo, a resposta diz se a conta existe. Decisao do
 * Jonathan (26/12): o silencio deixava o cliente esperando um e-mail que nunca
 * viria, e o checkout (`account-check`) ja revelava o mesmo.
 */
@Injectable()
export class CustomerLoginCodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly email: EmailService,
  ) {}

  private hash(customerId: string, code: string) {
    return createHmac('sha256', resolveJwtSecret()).update(`login-code:${customerId}:${code}`).digest('hex')
  }

  async request(identifier: string) {
    const customer = await this.auth.findCustomerByLoginIdentifier(identifier.trim())
    if (!customer) return { status: 'NOT_FOUND' as const }
    const to = realEmail(customer.email)
    if (!to) return { status: 'NO_EMAIL' as const }

    const now = Date.now()
    const recent = await this.prisma.customerLoginCode.findMany({
      where: { customerId: customer.id, createdAt: { gt: new Date(now - 60 * MINUTE) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, usedAt: true },
    })
    const sent = { status: 'SENT' as const, email: maskEmail(to) }
    if (recent[0] && !recent[0].usedAt && now - recent[0].createdAt.getTime() < RESEND_AFTER_MS) return sent
    if (recent.length >= MAX_CODES_PER_HOUR) {
      throw new HttpException('Já enviamos vários códigos. Use o último que chegou ou espere uma hora para pedir outro.', HttpStatus.TOO_MANY_REQUESTS)
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const created = await this.prisma.customerLoginCode.create({
      data: { customerId: customer.id, codeHash: this.hash(customer.id, code), expiresAt: new Date(now + CODE_TTL_MS) },
    })
    if (!(await this.email.sendLoginCode(to, customer.name, code))) {
      await this.prisma.customerLoginCode.deleteMany({ where: { id: created.id } })
      return { status: 'EMAIL_DOWN' as const }
    }
    await this.prisma.customerLoginCode.deleteMany({ where: { customerId: customer.id, createdAt: { lt: new Date(now - 24 * 60 * MINUTE) } } })
    return sent
  }

  async verify(identifier: string, code: string, ctx?: DeviceContext) {
    const customer = await this.auth.findCustomerByLoginIdentifier(identifier.trim())
    if (!customer) throw new BadRequestException(INVALID)

    const last = await this.prisma.customerLoginCode.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: 'desc' } })
    if (!last) throw new BadRequestException(INVALID)
    // Gasta o palpite ANTES de comparar, numa escrita so: varias requisicoes ao
    // mesmo tempo nao passam do limite.
    const attempt = await this.prisma.customerLoginCode.updateMany({
      where: { id: last.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    })
    if (attempt.count === 0) throw new BadRequestException('Este código não vale mais. Peça outro.')
    if (!timingSafeEqual(Buffer.from(last.codeHash), Buffer.from(this.hash(customer.id, code)))) throw new BadRequestException(INVALID)

    const claimed = await this.prisma.customerLoginCode.updateMany({ where: { id: last.id, usedAt: null }, data: { usedAt: new Date() } })
    if (claimed.count === 0) throw new BadRequestException('Este código não vale mais. Peça outro.')

    const session = await this.auth.openCustomerSession(customer, ctx) // recusa conta suspensa ou bloqueada
    // Quem quiser ja cria a senha nova na tela seguinte, sem saber a antiga.
    const passwordToken = randomBytes(32).toString('hex')
    await this.prisma.customer.update({
      where: { id: customer.id },
      data: { resetTokenHash: createHash('sha256').update(passwordToken).digest('hex'), resetTokenExpiresAt: new Date(Date.now() + CODE_TTL_MS) },
    })
    return { ...session, passwordToken }
  }
}
