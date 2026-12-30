import { Module } from '@nestjs/common'
import { TenantAccessGuard } from '../../common/guards/tenant-access.guard'
import { NotificationsModule } from '../notifications/notifications.module'
import { IntegrationsModule } from '../integrations/integrations.module'
import { OrdersModule } from '../orders/orders.module'
import { AdminPickingController } from './picking.controller'
import { PickerController } from './picker.controller'
import { CustomerSubstitutionsController } from './customer-substitutions.controller'
import { PickingService } from './picking.service'
import { PickerPeopleService } from './picker-people.service'
import { PickerCommissionService } from './picker-commission.service'
import { ScheduledOrderReminderScheduler } from './scheduled-order-reminder.scheduler'

@Module({
  imports: [NotificationsModule, IntegrationsModule, OrdersModule],
  controllers: [AdminPickingController, PickerController, CustomerSubstitutionsController],
  providers: [PickingService, PickerPeopleService, PickerCommissionService, ScheduledOrderReminderScheduler, TenantAccessGuard],
  exports: [PickingService],
})
export class PickingModule {}
