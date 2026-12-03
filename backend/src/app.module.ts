import { DynamicModule, Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { LoggerModule } from 'nestjs-pino'
import type { Redis } from 'ioredis'
import { ENV, type Env } from './config/env'
import { loggerParams } from './common/logging/logger'
import { ProblemFilter } from './common/errors/problem.filter'
import { IdempotencyInterceptor } from './common/idempotency/idempotency.interceptor'
import { OutboxService } from './common/outbox/outbox.service'
import { Clock, SystemClock } from './common/time/clock'
import { PrismaService } from './infra/prisma/prisma.service'
import { createRedis, REDIS } from './infra/redis/redis'
import { HealthController } from './modules/health/health.controller'

/** Shared kernel available to every module (BACKEND_MODULE_DESIGN §4.22). */
@Global()
@Module({})
export class CoreModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  static forRoot(env: Env): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: ENV, useValue: env },
        { provide: Clock, useClass: SystemClock },
        { provide: REDIS, useFactory: () => createRedis(env.REDIS_URL, 'puso-api') },
        PrismaService,
        OutboxService,
      ],
      exports: [ENV, Clock, REDIS, PrismaService, OutboxService],
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => undefined)
  }
}

@Module({})
export class AppModule {
  /** `extra` lets tests mount fixture controllers without touching production wiring. */
  static forRoot(env: Env, extra: { controllers?: DynamicModule['controllers'] } = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(loggerParams(env)), CoreModule.forRoot(env)],
      controllers: [HealthController, ...(extra.controllers ?? [])],
      providers: [
        { provide: APP_FILTER, useClass: ProblemFilter },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
      ],
    }
  }
}
