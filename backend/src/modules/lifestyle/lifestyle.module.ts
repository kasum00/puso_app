import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { HealthDataModule } from '../health-data'
import { LifestyleGoalsService } from './goals.service'
import { LifestyleEntriesController, LifestyleGoalsController, LifestyleRemindersController, MemberLifestyleController } from './lifestyle.controller'
import { LifestyleService } from './lifestyle.service'
import { LifestyleReportService } from './report-section.service'
import { LifestyleRemindersService } from './reminders.service'

@Module({
  imports: [AccessModule, ConsentModule, HealthDataModule],
  controllers: [MemberLifestyleController, LifestyleEntriesController, LifestyleGoalsController, LifestyleRemindersController],
  providers: [LifestyleService, LifestyleGoalsService, LifestyleRemindersService, LifestyleReportService],
  exports: [LifestyleReportService],
})
export class LifestyleModule {}
