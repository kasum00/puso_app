import { DynamicModule, Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core'
import { LoggerModule } from 'nestjs-pino'
import type { Redis } from 'ioredis'
import { ENV, type Env } from './config/env'
import { loggerParams } from './common/logging/logger'
import { ProblemFilter } from './common/errors/problem.filter'
import { AuditService } from './common/audit/audit.service'
import { AuthGuard } from './common/auth/auth.guard'
import { AccessTokenService } from './common/auth/jwt'
import { SessionState } from './common/auth/session-state'
import { RateLimiter } from './common/rate-limit/rate-limiter'
import { IdempotencyInterceptor } from './common/idempotency/idempotency.interceptor'
import { OutboxService } from './common/outbox/outbox.service'
import { Clock, SystemClock } from './common/time/clock'
import { ConsentWithdrawalHooks } from './common/consent/withdrawal-hooks'
import { PrismaService } from './infra/prisma/prisma.service'
import { createRedis, REDIS } from './infra/redis/redis'
import { SmsDispatcher } from './infra/sms/sms-queue'
import { AuthModule } from './modules/auth'
import { HealthController } from './modules/health/health.controller'
import { UsersModule } from './modules/users'
import { AuditReadModule } from './modules/audit'
import { ConsentModule } from './modules/consent'
import { HealthDataModule } from './modules/health-data'
import { HealthProfileModule } from './modules/health-profile'
import { AccessModule } from './modules/access'
import { AlertsModule } from './modules/alerts'
import { EmergencyModule } from './modules/emergency'
import { NotificationsModule } from './modules/notifications'
import { AiModule } from './modules/ai'
import { RiskModule } from './modules/risk'
import { AppointmentsModule } from './modules/appointments'
import { DirectoryModule } from './modules/directory'
import { MedicationsModule } from './modules/medications'
import { CareModule } from './modules/care'
import { LifestyleModule } from './modules/lifestyle'
import { ProgramsModule } from './modules/programs'
import { RecordsModule } from './modules/records'
import { ReportsModule } from './modules/reports'
import { StorageModule } from './infra/storage/storage.module'

/** Test seams. Production wiring passes nothing. */
export interface AppExtras {
  controllers?: DynamicModule['controllers']
}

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
        AuditService,
        RateLimiter,
        AccessTokenService,
        SessionState,
        // The API only enqueues SMS; the worker process owns the provider (M-1).
        SmsDispatcher,
        ConsentWithdrawalHooks,
      ],
      exports: [ENV, Clock, REDIS, PrismaService, OutboxService, AuditService, RateLimiter, AccessTokenService, SessionState, SmsDispatcher, ConsentWithdrawalHooks],
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => undefined)
  }
}

@Module({})
export class AppModule {
  /** `extra` lets tests mount fixture controllers without touching production wiring. */
  static forRoot(env: Env, extra: AppExtras = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(loggerParams(env)), CoreModule.forRoot(env), AuthModule, UsersModule, HealthProfileModule, ConsentModule, AuditReadModule, AccessModule, HealthDataModule, AlertsModule, NotificationsModule, EmergencyModule, StorageModule, MedicationsModule, RecordsModule, DirectoryModule, AppointmentsModule, ReportsModule, ProgramsModule, LifestyleModule, CareModule, AiModule, RiskModule],
      controllers: [HealthController, ...(extra.controllers ?? [])],
      providers: [
        { provide: APP_FILTER, useClass: ProblemFilter },
        // Every route requires a verified, non-revoked access token unless marked @Public().
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
      ],
    }
  }
}
