import { Injectable, Optional } from '@nestjs/common'
import axios from 'axios'
import { winstonLogger } from '../../common/logger'
import { TelegramService } from './telegram.service'

const RESEND_URL = 'https://api.resend.com/emails'
const ALERT_EVERY_MS = 6 * 60 * 60_000

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

/**
 * E-mail transacional via Resend (REST simples, sem SMTP): codigo de entrada do
 * cliente e recuperacao de senha. Sem chave ou com erro, devolve false em vez de
 * quebrar o fluxo que chamou -- e avisa a loja no Telegram: em 26/12/2026 a
 * chave de producao estava morta havia semanas, e ninguem sabia, porque o erro
 * so ia para o log e a tela dizia "confira seu e-mail".
 */
@Injectable()
export class EmailService {
  private readonly apiKey = process.env.RESEND_API_KEY
  private readonly from = process.env.RESEND_FROM_EMAIL || 'Antenor & Filhos <onboarding@resend.dev>'
  private lastAlertAt = 0

  constructor(@Optional() private readonly telegram?: TelegramService) {}

  async send(to: string, subject: string, html: string): Promise<boolean> {
    if (!this.apiKey) {
      this.failed('RESEND_API_KEY vazia')
      return false
    }
    try {
      await axios.post(RESEND_URL, { from: this.from, to, subject, html }, { headers: { Authorization: `Bearer ${this.apiKey}` }, timeout: 10000, signal: AbortSignal.timeout(12000) })
      return true
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      const detail = axios.isAxiosError(error) ? String(error.response?.data?.message || error.message) : String(error)
      // 422 e problema daquele endereco (digitado errado), nao do servico.
      this.failed(`${status ?? 'sem resposta'}: ${detail}`, status !== 422)
      return false
    }
  }

  /** A chave ainda vale? Corpo vazio: o Resend confere a chave e recusa o resto, sem enviar nada. */
  async checkKey(): Promise<{ ok: boolean; detail: string }> {
    if (!this.apiKey) return { ok: false, detail: 'a chave do Resend não está configurada' }
    const res = await axios.post(RESEND_URL, {}, { headers: { Authorization: `Bearer ${this.apiKey}` }, timeout: 10000, signal: AbortSignal.timeout(12000), validateStatus: () => true })
    if (res.status === 422 || (res.status === 400 && !/api key/i.test(String(res.data?.message)))) return { ok: true, detail: 'chave aceita, e-mails saindo' }
    return { ok: false, detail: `o Resend recusou (${res.status}: ${res.data?.message ?? 'sem detalhe'}); cliente não recebe o código para entrar` }
  }

  private failed(reason: string, alert = true) {
    winstonLogger.error('email_nao_enviado', { motivo: reason })
    if (!alert || !this.telegram || Date.now() - this.lastAlertAt < ALERT_EVERY_MS) return
    this.lastAlertAt = Date.now()
    this.telegram
      .send(`📧 Os e-mails da loja não estão saindo.\n\nQuem esqueceu a senha não recebe o código para entrar. Enquanto isso, o site oferece o WhatsApp da loja.\n\nO que fazer: abrir resend.com/api-keys e ver se a chave da loja ainda existe.\nMotivo: ${reason}`)
      .catch(() => undefined)
  }

  async sendLoginCode(to: string, name: string, code: string): Promise<boolean> {
    const first = escapeHtml(name.trim().split(/\s+/)[0] || 'cliente')
    // O codigo vai no assunto: da para ler na notificacao, sem abrir o e-mail.
    return this.send(
      to,
      `${code} é o seu código para entrar - Antenor & Filhos`,
      `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #231F20;">
        <h2 style="color: #5D082A;">Seu código para entrar</h2>
        <p>Olá, ${first}! Digite este código no site:</p>
        <p style="font-size: 34px; font-weight: bold; letter-spacing: 8px; background: #F8F4EA; border-radius: 12px; padding: 16px; text-align: center;">${code}</p>
        <p>Ele vale por 15 minutos.</p>
        <p style="color:#666;font-size:13px;">Não foi você? Ignore este e-mail. Nunca passe este código para ninguém: a loja não pede.</p>
      </div>
    `,
    )
  }

  async sendPasswordReset(to: string, name: string, resetUrl: string): Promise<boolean> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #5D082A;">Redefinir senha</h2>
        <p>Olá, ${escapeHtml(name)}.</p>
        <p>Recebemos um pedido de redefinição de senha para a sua conta no Antenor & Filhos. Se não foi você, ignore este e-mail.</p>
        <p><a href="${resetUrl}" style="display:inline-block;background:#5D082A;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;">Redefinir senha</a></p>
        <p style="color:#888;font-size:13px;">Esse link expira em 1 hora. Se você não pediu isso, ignore este e-mail.</p>
      </div>
    `
    return this.send(to, 'Redefinir sua senha - Antenor & Filhos', html)
  }
}
