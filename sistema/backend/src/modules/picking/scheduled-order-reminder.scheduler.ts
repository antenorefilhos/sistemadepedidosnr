import { Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { winstonLogger } from '../../common/logger'
import { PickingService } from './picking.service'

/** Avisos da equipe com hora marcada -- ver `PickingService.sendDuePickingAlerts`. */
@Injectable()
export class ScheduledOrderReminderScheduler {
  private isRunning = false

  constructor(private readonly pickingService: PickingService) {}

  @Cron('* * * * *', { name: 'scheduled-order-reminder' })
  async handle(): Promise<void> {
    if (this.isRunning) return
    this.isRunning = true
    try {
      await this.pickingService.sendDuePickingAlerts()
    } catch (error) {
      winstonLogger.error(`aviso_separacao_falhou: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.isRunning = false
    }
  }
}
