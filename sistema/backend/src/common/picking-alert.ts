import { nextOpenAt, type HoursConfig } from './delivery-hours'

/** Agendado: a separacao comeca 1 h antes do horario marcado. */
export const PICKING_LEAD_MS = 3600_000

type OrderTimes = { createdAt: Date; scheduledFor?: Date | null }

/**
 * Aviso para a equipe so sai com a loja aberta (Jonathan, 24/12/2026): antes de
 * abrir o caixa nao ha quem separe. O que cairia com a loja fechada espera a
 * abertura, contando domingo, feriado e data especial.
 */
export const pickingArrivalAt = (config: HoursConfig | null, order: OrderTimes): Date =>
  nextOpenAt(config, order.createdAt)

/** A partir de quando cobrar a separacao: a chegada ou, no agendado, 1 h antes do horario. */
export const pickingAlertFrom = (config: HoursConfig | null, order: OrderTimes): Date => {
  const start = order.scheduledFor ? order.scheduledFor.getTime() - PICKING_LEAD_MS : 0
  return nextOpenAt(config, new Date(Math.max(order.createdAt.getTime(), start)))
}

export const isStoreOpen = (config: HoursConfig | null, now: Date): boolean =>
  nextOpenAt(config, now).getTime() === now.getTime()
