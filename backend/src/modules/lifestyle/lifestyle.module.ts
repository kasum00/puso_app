import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { HealthDataModule } from '../health-data'
import { LifestyleEntriesController, MemberLifestyleController } from './lifestyle.controller'
import { LifestyleService } from './lifestyle.service'

@Module({ imports: [AccessModule, ConsentModule, HealthDataModule], controllers: [MemberLifestyleController, LifestyleEntriesController], providers: [LifestyleService] })
export class LifestyleModule {}
