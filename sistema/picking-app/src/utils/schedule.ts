/** Mesma 1 h do quadro do admin e do Notificador: antes disso não é hora de separar. */
export const SCHEDULE_LEAD_MS = 60 * 60 * 1000

const TZ = 'America/Sao_Paulo'
const dayOf = (at: Date) => at.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })

function label(at: Date, now: Date): string {
  const time = at.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
  const day = dayOf(at)
  if (day === dayOf(now)) return `hoje ${time}`
  if (day === dayOf(new Date(now.getTime() + 24 * 3600_000))) return `amanhã ${time}`
  return `${day} ${time}`
}

/** Horário marcado e, se ainda for cedo, a partir de quando separar. Null = pedido sem agendamento. */
export function scheduleInfo(scheduledFor?: string | null, now = new Date(), alertFrom?: string | null): { when: string; startAt: string | null } | null {
  if (!scheduledFor) return null
  const at = new Date(scheduledFor)
  if (Number.isNaN(at.getTime())) return null
  const start = alertFrom ? new Date(alertFrom) : new Date(at.getTime() - SCHEDULE_LEAD_MS)
  return { when: label(at, now), startAt: start > now ? label(start, now) : null }
}
