const TZ = 'America/Sao_Paulo'
const dayOf = (at: Date) => at.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })

/** "hoje 07:00", "amanhã 07:00", "26/12 14:00", no horário da loja (o container roda em UTC). */
export function scheduleLabel(scheduledFor: Date | null | undefined, now = new Date()): string | null {
  if (!scheduledFor || Number.isNaN(scheduledFor.getTime())) return null
  const time = scheduledFor.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
  const day = dayOf(scheduledFor)
  if (day === dayOf(now)) return `hoje ${time}`
  if (day === dayOf(new Date(now.getTime() + 24 * 3600_000))) return `amanhã ${time}`
  return `${day} ${time}`
}
