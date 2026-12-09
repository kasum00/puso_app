import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { defaultChannelAdapters, NOTIFICATION_CHANNELS } from './channels'
import { NotificationsController } from './notifications.controller'
import { NotificationsService } from './notifications.service'

@Module({
  imports: [AccessModule, ConsentModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, { provide: NOTIFICATION_CHANNELS, useFactory: defaultChannelAdapters }],
  exports: [NotificationsService, NOTIFICATION_CHANNELS],
})
export class NotificationsModule {}
