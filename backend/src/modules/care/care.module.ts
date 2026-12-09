import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { NotificationsModule } from '../notifications'
import { CareController, MemberNudgeController } from './care.controller'
import { CareService } from './care.service'

@Module({ imports: [AccessModule, ConsentModule, NotificationsModule], controllers: [CareController, MemberNudgeController], providers: [CareService] })
export class CareModule {}
