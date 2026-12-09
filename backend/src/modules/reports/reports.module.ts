import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { LifestyleModule } from '../lifestyle'
import { MedicationsModule } from '../medications'
import { ProgramsModule } from '../programs'
import { ReportBuilder } from './report.builder'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'

// The report builder uses the SAME adherence and goals services as their endpoints, so a report can never disagree with them.
@Module({ imports: [AccessModule, ConsentModule, LifestyleModule, MedicationsModule, ProgramsModule], controllers: [ReportsController], providers: [ReportsService, ReportBuilder], exports: [ReportsService] })
export class ReportsModule {}
