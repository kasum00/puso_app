import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common'
import { CurrentPrincipal, type Principal, type RequestWithPrincipal } from '../../common/auth/principal'
import { Idempotent } from '../../common/idempotency/idempotency.interceptor'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { ENV, type Env } from '../../config/env'
import { MemberParamSchema } from '../access'
import { requestContext } from '../auth'
import { FilesService } from './files.service'
import { RecordsService } from './records.service'
import { RecordCreateSchema, RecordIdSchema, RecordListQuerySchema, UploadRequestSchema, type RecordCreateBody, type RecordListQuery, type UploadRequestBody } from './schemas'

const target = (p: Principal, m: string): string => (m === 'me' ? p.userId : m.toLowerCase())

@Controller('members/:memberId/records')
export class MemberRecordsController {
  constructor(private readonly records: RecordsService, private readonly files: FilesService, @Inject(ENV) private readonly env: Env) {}

  @Get()
  list(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Query(new ZodValidationPipe(RecordListQuerySchema)) q: RecordListQuery) {
    return this.records.list(p.userId, target(p, m), q, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Post('uploads') @HttpCode(201)
  upload(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(UploadRequestSchema)) body: UploadRequestBody) {
    return this.files.initiate(p.userId, target(p, m), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Post() @HttpCode(201) @Idempotent()
  create(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('memberId', new ZodValidationPipe(MemberParamSchema)) m: string, @Body(new ZodValidationPipe(RecordCreateSchema)) body: RecordCreateBody) {
    return this.records.create(p.userId, target(p, m), body, requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}

@Controller('records')
export class RecordsController {
  constructor(private readonly records: RecordsService, @Inject(ENV) private readonly env: Env) {}

  @Get(':recordId')
  get(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('recordId', new ZodValidationPipe(RecordIdSchema)) id: string) {
    return this.records.get(p.userId, id.toLowerCase(), requestContext(req, this.env.LOG_HASH_PEPPER))
  }

  @Get(':recordId/file')
  file(@CurrentPrincipal() p: Principal, @Req() req: RequestWithPrincipal, @Param('recordId', new ZodValidationPipe(RecordIdSchema)) id: string) {
    return this.records.fileLink(p.userId, id.toLowerCase(), requestContext(req, this.env.LOG_HASH_PEPPER))
  }
}
