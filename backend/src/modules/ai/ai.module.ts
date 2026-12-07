import { Module } from '@nestjs/common'
import { ENV, type Env } from '../../config/env'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { HealthDataModule } from '../health-data'
import { AiController } from './ai.controller'
import { AiService } from './ai.service'
import { ContextBuilder } from './context.builder'
import { InsightsService } from './insights.service'
import { DeterministicTestGateway, LLM_GATEWAY, NoLlmGateway } from './llm.gateway'

@Module({
  imports: [AccessModule, ConsentModule, HealthDataModule],
  controllers: [AiController],
  providers: [
    AiService, InsightsService, ContextBuilder,
    // The ONLY place a provider is chosen. `none` (default) = truthful AI_UNAVAILABLE. A real provider is a new adapter + legal assessment (L2/L3).
    { provide: LLM_GATEWAY, inject: [ENV], useFactory: (env: Env) => (env.LLM_PROVIDER === 'test_deterministic' ? new DeterministicTestGateway() : new NoLlmGateway()) },
  ],
  exports: [AiService],
})
export class AiModule {}
