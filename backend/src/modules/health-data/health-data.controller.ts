import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { IngestService, type IngestResult } from './ingest.service'
import { MeasurementsService, type MeasurementView } from './measurements.service'
import type { MetricCode } from './metrics'
import { ReadsService } from './reads.service'
import {
  IngestBatchSchema, LatestQuerySchema, ManualMeasurementCreateSchema, ManualMeasurementPatchSchema, MeasurementIdSchema, MeasurementListQuerySchema, MetricParamSchema, SeriesQuerySchema,
  type IngestBatchBody, type ManualMeasurementCreateBody, type ManualMeasurementPatchBody, type MeasurementListQuery, type SeriesQuery,
} from './schemas'

const target = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

/**
 * Health data of ONE member. `me` resolves from the verified principal; a UUID is only ever the TARGET of the
 * request, never an identity. Each handler's service calls AccessPolicy before it reads or writes anything.
 */
@Controller('members/:memberId')
export class MemberHealthController {
  constructor(private readonly reads: ReadsService, private readonly measurements: MeasurementsService, @Inject(ENV) private readonly env: Env) {}

  @Get('vitals/latest')
  latest(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(LatestQuerySchema)) q: { metrics?: MetricCode[] }) {
    return this.reads.latest(p.userId, target(p, m), q.metrics, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('vitals/:metric/series')
  series(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Param('metric', new ZodValidationPipe(MetricParamSchema)) metric: MetricCode, @Query(new ZodValidationPipe(SeriesQuerySchema)) q: SeriesQuery) {
    return this.reads.series(p.userId, target(p, m), metric, q, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('baselines')
  baselines(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string) {
    return this.reads.baselines(p.userId, target(p, m), requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get('measurements')
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(MeasurementListQuerySchema)) q: MeasurementListQuery) {
    return this.measurements.list(p.userId, target(p, m), q, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Post('measurements') @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(ManualMeasurementCreateSchema)) body: ManualMeasurementCreateBody): Promise<MeasurementView> {
    return this.measurements.createManual(p.userId, target(p, m), body, String(req.headers['idempotency-key']), requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

/** Edit / delete a MANUAL measurement by id. The id never selects an owner: the service resolves it and authorizes against its subject. */
@Controller('measurements')
export class MeasurementsController {
  constructor(private readonly measurements: MeasurementsService, @Inject(ENV) private readonly env: Env) {}

  @Patch(':measurementId')
  patch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('measurementId', new ZodValidationPipe(MeasurementIdSchema)) id: string, @Body(new ZodValidationPipe(ManualMeasurementPatchSchema)) body: ManualMeasurementPatchBody): Promise<MeasurementView> {
    return this.measurements.patchManual(p.userId, id.toLowerCase(), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Delete(':measurementId') @HttpCode(204)
  async remove(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('measurementId', new ZodValidationPipe(MeasurementIdSchema)) id: string): Promise<void> {
    await this.measurements.deleteManual(p.userId, id.toLowerCase(), requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

@Controller('ingest')
export class IngestController {
  constructor(private readonly ingest: IngestService, @Inject(ENV) private readonly env: Env) {}

  @Post('batches') @HttpCode(200)
  batch(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Body(new ZodValidationPipe(IngestBatchSchema)) body: IngestBatchBody): Promise<IngestResult> {
    return this.ingest.ingest(p.userId, body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
