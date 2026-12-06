import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { AlertsController } from './alerts.controller'
import { AlertsService } from './alerts.service'
import { ALERT_RULE_EVALUATORS, PRODUCTION_EVALUATORS } from './evaluators'

@Module({
  imports: [AccessModule],
  controllers: [AlertsController],
  providers: [AlertsService, { provide: ALERT_RULE_EVALUATORS, useValue: PRODUCTION_EVALUATORS }],
  exports: [AlertsService, ALERT_RULE_EVALUATORS],
})
export class AlertsModule {}
