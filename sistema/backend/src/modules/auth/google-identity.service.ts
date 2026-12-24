import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { OAuth2Client } from 'google-auth-library'
import { winstonLogger } from '../../common/logger'

export type GoogleIdentity = {
  /** Identificador estavel da conta Google. O e-mail dela pode mudar. */
  sub: string
  email: string | null
  name: string
  /**
   * O Google so garante quem e o dono do e-mail em @gmail.com ou em dominio
   * Workspace (`hd`). Conta Google aberta com e-mail de outro provedor pode ter
   * sido verificada ha anos: ali o e-mail sozinho nao abre conta existente.
   */
  ownsEmail: boolean
}

const PRAZO_MS = 8_000

/** Confere o ID token do "Entrar com Google" (assinatura, emissor, validade e client id). */
@Injectable()
export class GoogleIdentityService {
  private readonly client = new OAuth2Client()

  async verify(credential: string): Promise<GoogleIdentity> {
    const audience = process.env.GOOGLE_CLIENT_ID?.trim()
    // Sem client id a biblioteca NAO confere o `aud`, e valeria token emitido para outro site.
    if (!audience) throw new ServiceUnavailableException('Entrar com Google não está disponível agora.')

    let timer: NodeJS.Timeout | undefined
    try {
      // Prazo total: a primeira chamada baixa as chaves publicas do Google.
      const ticket = await Promise.race([
        this.client.verifyIdToken({ idToken: credential, audience }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('prazo esgotado')), PRAZO_MS)
        }),
      ])
      const payload = ticket.getPayload()
      if (!payload?.sub) throw new Error('token sem sub')
      const email = payload.email_verified && payload.email ? payload.email.trim().toLowerCase() : null
      return {
        sub: payload.sub,
        email,
        name: String(payload.name || '').trim(),
        ownsEmail: Boolean(email && (email.endsWith('@gmail.com') || payload.hd)),
      }
    } catch (error) {
      // So o motivo: o token nunca vai para o log.
      winstonLogger.warn(`google_login_recusado: ${(error instanceof Error ? error.message : 'erro').slice(0, 80)}`)
      throw new UnauthorizedException('Não foi possível confirmar sua conta Google. Tente de novo.')
    } finally {
      clearTimeout(timer)
    }
  }
}
