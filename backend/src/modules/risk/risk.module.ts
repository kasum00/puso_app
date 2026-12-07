import { Module } from '@nestjs/common'
import { ENV, type Env } from '../../config/env'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { HealthDataModule } from '../health-data'
import { FastApiRiskEngine, NoRiskEngine, RISK_ENGINE } from './risk.engine'
import { RiskController } from './risk.controller'
import { RiskService } from './risk.service'

@Module({
  imports: [AccessModule, ConsentModule, HealthDataModule],
  controllers: [RiskController],
  providers: [
    RiskService,
    // The ONLY place the engine is chosen. `none` (default) = `not_available`. `fastapi` = the private service; it needs an approved model version to be asked anything.
    { provide: RISK_ENGINE, inject: [ENV], useFactory: (env: Env) => (env.RISK_ENGINE_PROVIDER === 'fastapi' && env.RISK_ENGINE_URL && env.RISK_ENGINE_TOKEN ? new FastApiRiskEngine(env.RISK_ENGINE_URL, env.RISK_ENGINE_TOKEN, env.RISK_ENGINE_TIMEOUT_MS, env.AI_EXTERNAL_TRANSMISSION_APPROVED) : new NoRiskEngine()) },
  ],
  exports: [RiskService],
})
export class RiskModule {}
