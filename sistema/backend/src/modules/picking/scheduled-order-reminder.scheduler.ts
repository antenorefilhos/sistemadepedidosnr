import { Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { winstonLogger } from '../../common/logger'
import { PickingService } from './picking.service'

/** Lembrete de pedido agendado, 1 h antes -- ver `PickingService.remindScheduledOrders`. */
@Injectable()
export class ScheduledOrderReminderScheduler {
  private isRunning = false

  constructor(private readonly pickingService: PickingService) {}

  @Cron('* * * * *', { name: 'scheduled-order-reminder' })
  async handle(): Promise<void> {
    if (this.isRunning) return
    this.isRunning = true
    try {
      await this.pickingService.remindScheduledOrders()
    } catch (error) {
      winstonLogger.error(`lembrete_agendado_falhou: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.isRunning = false
    }
  }
}
