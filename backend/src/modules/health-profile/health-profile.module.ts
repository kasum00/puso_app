import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { HealthProfileController, MemberReadsController } from './health-profile.controller'
import { HealthProfileService } from './health-profile.service'

@Module({ imports: [AccessModule], controllers: [HealthProfileController, MemberReadsController], providers: [HealthProfileService] })
export class HealthProfileModule {}
