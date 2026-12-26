/**
 * E-mail em que da para escrever. O checkout convidado inventa
 * `guest.<whatsapp>@checkout.local` quando o cliente nao informa nenhum.
 */
export const realEmail = (email?: string | null) => (email && !email.toLowerCase().endsWith('@checkout.local') ? email : null)

/** "fabiola@gmail.com" -> "fa•••@gmail.com": o dono reconhece, os outros nao descobrem. */
export function maskEmail(email: string) {
  const at = email.lastIndexOf('@')
  return `${email.slice(0, Math.min(2, Math.max(1, at - 1)))}•••${email.slice(at)}`
}
