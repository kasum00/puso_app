import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { decodeCursor, toPage, type Page } from '../../common/pagination/cursor'
import { ConsentWithdrawalHooks } from '../../common/consent/withdrawal-hooks'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import type { ConsentUpdateBody } from './schemas'

export interface ConsentView {
  purpose: string
  granted: boolean
  required: boolean
  textVersion: string
  updatedAt: string | null
}

export interface ConsentHistoryItem {
  purpose: string
  granted: boolean
  at: string
  textVersion: string
}

interface LatestRow {
  purpose: string
  purpose_version: number
  granted: boolean
  expires_at: Date | null
  recorded_at: Date
}

/** Microsecond-exact sort key so keyset paging never skips or repeats rows (JS Dates stop at ms). */
const US = Prisma.sql`to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

/**
 * Consent ledger. Each decision is a new append-only row; the current state of a purpose is its
 * newest row. Withdrawing records a withdrawal — it never deletes earlier evidence and does NOT by
 * itself erase data (stopping processing for the purpose is what it means). Consent is not
 * authorization: it is one input that Phase 21's access policy will combine with grants.
 */
@Injectable()
export class ConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly hooks: ConsentWithdrawalHooks,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private isCurrent(row: Pick<LatestRow, 'granted' | 'expires_at'> | undefined, now: Date): boolean {
    return !!row && row.granted && (row.expires_at === null || row.expires_at.getTime() > now.getTime())
  }

  /** Is the newest decision for `purpose` a live grant? Used by access control; same rule as `list`. */
  async hasCurrent(userId: string, purpose: string, tx: Tx = this.prisma): Promise<boolean> {
    const [row] = await tx.$queryRaw<LatestRow[]>`
      SELECT purpose, purpose_version, granted, expires_at, recorded_at FROM consent_records
      WHERE user_id = ${userId}::uuid AND purpose = ${purpose} ORDER BY recorded_at DESC, id DESC LIMIT 1`
    return this.isCurrent(row, this.clock.now())
  }

  async list(userId: string): Promise<{ items: ConsentView[] }> {
    const now = this.clock.now()
    const [purposes, latest] = await Promise.all([
      this.prisma.consentPurpose.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.$queryRaw<LatestRow[]>`
        SELECT DISTINCT ON (purpose) purpose, purpose_version, granted, expires_at, recorded_at
        FROM consent_records WHERE user_id = ${userId}::uuid
        ORDER BY purpose, recorded_at DESC, id DESC`,
    ])
    const byPurpose = new Map(latest.map((r) => [r.purpose, r]))
    return {
      items: purposes.map((p) => {
        const r = byPurpose.get(p.code)
        return { purpose: p.code, granted: this.isCurrent(r, now), required: p.requiredForDevice, textVersion: String(p.version), updatedAt: r ? r.recorded_at.toISOString() : null }
      }),
    }
  }

  async put(userId: string, purposeCode: string, body: ConsentUpdateBody, ctx: RequestContext): Promise<ConsentView> {
    const now = this.clock.now()
    const purpose = await this.prisma.consentPurpose.findUnique({ where: { code: purposeCode } })
    if (!purpose) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'purpose', message: 'Mục đích không hợp lệ' }] })
    // Placeholder text (version 0) is for development and tests only; it can never back a real grant.
    if (body.granted && purpose.version === 0 && (this.env.NODE_ENV === 'production' || this.env.NODE_ENV === 'staging')) {
      throw new AppError('CONFLICT', 'Chưa có văn bản đồng thuận được duyệt cho mục đích này')
    }
    if (body.textVersion !== String(purpose.version)) {
      throw new AppError('CONFLICT', 'Phiên bản văn bản đồng thuận đã thay đổi; hãy hiển thị lại văn bản mới')
    }
    // CONSENT_LOCKED (withdrawing a consent a paired device depends on) needs the devices module (Phase 23).
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { status: true } })
      if (!user || user.status !== 'active') throw new AppError('UNAUTHENTICATED')
      // One decision at a time per (user, purpose): concurrent identical requests record once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`consent:${userId}:${purpose.code}`}, 0))`
      const [last] = await tx.$queryRaw<LatestRow[]>`
        SELECT purpose, purpose_version, granted, expires_at, recorded_at FROM consent_records
        WHERE user_id = ${userId}::uuid AND purpose = ${purpose.code} ORDER BY recorded_at DESC, id DESC LIMIT 1`
      const unchanged = last && this.isCurrent(last, now) === body.granted && last.purpose_version === purpose.version && (body.granted || !last.granted)
      let at = last?.recorded_at ?? null
      if (!unchanged) {
        const expiresAt = body.granted && purpose.defaultExpiryDays ? new Date(now.getTime() + purpose.defaultExpiryDays * 86_400_000) : null
        // clock_timestamp() (not the request's start time) so records made under the lock are strictly ordered.
        const [rec] = await tx.$queryRaw<{ id: string; recorded_at: Date }[]>`
          INSERT INTO consent_records (user_id, purpose, purpose_version, granted, expires_at, source, recorded_at, ip_hash, client_label)
          VALUES (${userId}::uuid, ${purpose.code}, ${purpose.version}, ${body.granted}, ${expiresAt}, ${body.source ?? 'settings'}, clock_timestamp(), ${ctx.ipHash}, ${ctx.clientLabel})
          RETURNING id::text AS id, recorded_at`
        if (!rec) throw new AppError('INTERNAL')
        at = rec.recorded_at
        await this.audit.record({
          action: body.granted ? 'consent.record.granted' : 'consent.record.withdrawn', outcome: 'allowed', actorType: 'user', actorUserId: userId, subjectUserId: userId,
          resourceType: 'consent_record', resourceId: rec.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel,
          details: { consentPurpose: purpose.code, textVersion: purpose.version },
        }, tx)
        if (!body.granted) await this.hooks.run(tx, userId, purpose.code)
      }
      return { purpose: purpose.code, granted: body.granted, required: purpose.requiredForDevice, textVersion: String(purpose.version), updatedAt: at ? at.toISOString() : null }
    })
  }

  async history(userId: string, limit: number, cursor?: string): Promise<Page<ConsentHistoryItem & { id: string; sort: string }>> {
    const after = cursor ? decodeCursor(cursor) : null
    const rows = await this.prisma.$queryRaw<{ id: string; purpose: string; granted: boolean; purpose_version: number; recorded_at: Date; sort_key: string }[]>`
      SELECT id::text AS id, purpose, granted, purpose_version, recorded_at, ${US} AS sort_key
      FROM consent_records
      WHERE user_id = ${userId}::uuid
      ${after ? Prisma.sql`AND (recorded_at, id) < (${after.sort}::timestamptz, ${after.id}::uuid)` : Prisma.empty}
      ORDER BY recorded_at DESC, id DESC
      LIMIT ${limit + 1}`
    const items = rows.map((r) => ({ id: r.id, sort: r.sort_key, purpose: r.purpose, granted: r.granted, at: r.recorded_at.toISOString(), textVersion: String(r.purpose_version) }))
    return toPage(items, limit, (r) => ({ sort: r.sort, id: r.id }))
  }
}
