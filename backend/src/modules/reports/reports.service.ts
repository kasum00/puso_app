import { createHash, randomBytes } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import type { RequestContext } from '../auth'
import { GENERATOR_VERSION, ReportBuilder, jsonb, type Excluded, type ReportSection } from './report.builder'
import type { ReportCreateBody, ReportQuery, ShareCreateBody } from './schemas'

/** A live (never stored) report has no row: this nil id, `snapshot: false`, tells the client so. */
export const LIVE_REPORT_ID = '00000000-0000-0000-0000-000000000000'
const SNAPSHOTS_PER_DAY = 50
const ACTIVE_SHARES_PER_USER = 50
const MAX_SHARE_DAYS = 90

export interface ReportView {
  id: string; kind: 'personal' | 'family'; generatedAt: string; period: { from: string; to: string }; members: string[]
  sections: { code: string; title: string; memberId: string; scope: string; data: Record<string, unknown> }[]; excluded: Excluded[]; snapshot: boolean
}
export interface ShareView {
  id: string; reportId: string; recipientType: 'link'; recipientName: null; url: string | null; expiresAt: string; status: 'active' | 'revoked' | 'expired'; viewCount: number; createdAt: string
}

interface RRow { id: string; owner: string; kind: 'personal' | 'family'; from: Date; to: Date; members: string[]; content: unknown; excluded: unknown; generated_at: Date }
interface SRow { id: string; report_id: string; expires_at: Date; revoked_at: Date | null; view_count: number; created_at: Date }

const day = (d: Date) => d.toISOString().slice(0, 10)
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/**
 * Personal and family reports, immutable snapshots, and secure share links (BD-66).
 *  - A live report is computed per request and never stored.
 *  - A snapshot is stored once (no UPDATE/DELETE privilege) with, per section, WHOSE data and WHICH scope it came from.
 *  - EVERY read of a snapshot (by its owner, or by anyone holding a share link) re-checks the owner's CURRENT access section by section;
 *    a section the owner can no longer read is removed and listed in `excluded`. A report therefore never outlives a revoked permission.
 *  - Only the owner's own (`personal`) report can be shared, and only by link; the link is a 256-bit random token of which only the
 *    SHA-256 is stored (the URL is returned once, at creation, and can never be recovered).
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService, private readonly builder: ReportBuilder, private readonly audit: AuditService, private readonly outbox: OutboxService,
    private readonly clock: Clock, private readonly limiter: RateLimiter, @Inject(ENV) private readonly env: Env,
  ) {}

  private liveView(kind: 'personal' | 'family', b: Awaited<ReturnType<ReportBuilder['build']>>, id: string, generatedAt: Date, snapshot: boolean): ReportView {
    return { id, kind, generatedAt: generatedAt.toISOString(), period: b.period, members: b.members, sections: b.sections, excluded: b.excluded, snapshot }
  }

  async live(actorId: string, kind: 'personal' | 'family', q: ReportQuery, ctx: RequestContext): Promise<ReportView> {
    return this.prisma.$transaction(async (tx) => this.liveView(kind, await this.builder.build(tx, actorId, kind, q, q.memberIds, q.sections, ctx), LIVE_REPORT_ID, this.clock.now(), false))
  }

  async create(actorId: string, body: ReportCreateBody, ctx: RequestContext): Promise<ReportView> {
    return this.prisma.$transaction(async (tx) => {
      const now = this.clock.now()
      const [c] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM health_reports WHERE owner_user_id = ${actorId}::uuid AND generated_at > ${new Date(now.getTime() - 86_400_000)}`
      if (Number(c?.n ?? 0) >= SNAPSHOTS_PER_DAY) throw new AppError('RATE_LIMITED', 'Too many report snapshots today.', { retryAfter: 3600 })
      const b = await this.builder.build(tx, actorId, body.kind, { from: body.from, to: body.to }, body.memberIds, body.sections, ctx)
      const [r] = await tx.$queryRaw<{ id: string; at: Date }[]>`
        INSERT INTO health_reports (owner_user_id, kind, period_from, period_to, time_zone, members, content, excluded, generator_version)
        VALUES (${actorId}::uuid, ${body.kind}, ${b.period.from}::date, ${b.period.to}::date, ${b.timeZone}, ${b.members}::uuid[], ${jsonb(b.sections)}, ${jsonb(b.excluded)}, ${GENERATOR_VERSION})
        RETURNING id::text, generated_at AS at`
      const row = r as { id: string; at: Date }
      await this.audit.record({ action: 'report.snapshot.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'report', resourceId: row.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { kind: body.kind, members: b.members.length, sections: b.sections.length } }, tx)
      return this.liveView(body.kind, b, row.id, row.at, true)
    })
  }

  private async load(tx: Tx, id: string): Promise<RRow | undefined> {
    const [r] = await tx.$queryRaw<RRow[]>`SELECT id::text, owner_user_id::text AS owner, kind, period_from AS "from", period_to AS "to", members::text[] AS members, content, excluded, generated_at FROM health_reports WHERE id = ${id}::uuid`
    return r
  }

  /** The snapshot as it may be shown NOW (see class comment). */
  async shown(tx: Tx, r: RRow, viaLink = false): Promise<ReportView> {
    const f = await this.builder.refilter(tx, r.owner, Array.isArray(r.content) ? (r.content as ReportSection[]) : [], Array.isArray(r.excluded) ? (r.excluded as Excluded[]) : [], viaLink)
    return { id: r.id, kind: r.kind, generatedAt: r.generated_at.toISOString(), period: { from: day(r.from), to: day(r.to) }, members: r.members, sections: f.sections, excluded: f.excluded, snapshot: true }
  }

  async get(actorId: string, id: string): Promise<ReportView> {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.load(tx, id)
      if (!r || r.owner !== actorId) throw notFound() // somebody else's snapshot is the same 404 as a missing one
      return this.shown(tx, r)
    })
  }

  // ---------------------------------------------------------------------------------------------------------------- shares
  async createShare(actorId: string, reportId: string, body: ShareCreateBody, ctx: RequestContext): Promise<ShareView> {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.load(tx, reportId)
      if (!r || r.owner !== actorId) throw notFound()
      if (body.recipientType !== 'link') throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'recipientType', message: 'Only link sharing is supported' }] })
      if (r.kind !== 'personal') throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'reportId', message: 'Only a personal report can be shared; a family report holds other people\'s data' }] })
      await this.builder.assertLinkShareable(tx, actorId, r.content)
      const now = this.clock.now()
      const expires = new Date(body.expiresAt)
      if (expires.getTime() <= now.getTime() + 60_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'expiresAt', message: 'Must be in the future' }] })
      if (expires.getTime() > now.getTime() + MAX_SHARE_DAYS * 86_400_000) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'expiresAt', message: `At most ${MAX_SHARE_DAYS} days` }] })
      const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM report_shares WHERE shared_by = ${actorId}::uuid AND revoked_at IS NULL AND expires_at > ${now}`
      if (Number(n?.n ?? 0) >= ACTIVE_SHARES_PER_USER) throw new AppError('LIMIT_REACHED', `At most ${ACTIVE_SHARES_PER_USER} active links.`)
      const token = randomBytes(32).toString('base64url')
      const [s] = await tx.$queryRaw<{ id: string; created_at: Date }[]>`
        INSERT INTO report_shares (report_id, shared_by, link_token_hash, expires_at, created_at) VALUES (${reportId}::uuid, ${actorId}::uuid, ${sha256(token)}, ${expires}, ${now}) RETURNING id::text, created_at`
      const row = s as { id: string; created_at: Date }
      // The audit trail never holds the token or the URL.
      await this.audit.record({ action: 'report.share.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'report_share', resourceId: row.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { reportId, ttlDays: Math.round((expires.getTime() - now.getTime()) / 86_400_000) } }, tx)
      const base = (this.env.REPORT_SHARE_BASE_URL ?? '/api/v1').replace(/\/+$/, '')
      return { id: row.id, reportId, recipientType: 'link', recipientName: null, url: `${base}/reports/shared/${token}`, expiresAt: expires.toISOString(), status: 'active', viewCount: 0, createdAt: row.created_at.toISOString() }
    })
  }

  private status(s: SRow, now: Date): ShareView['status'] { return s.revoked_at ? 'revoked' : s.expires_at.getTime() <= now.getTime() ? 'expired' : 'active' }

  async listShares(actorId: string): Promise<{ items: ShareView[] }> {
    const now = this.clock.now()
    const rows = await this.prisma.$queryRaw<SRow[]>`SELECT id::text, report_id::text, expires_at, revoked_at, view_count, created_at FROM report_shares WHERE shared_by = ${actorId}::uuid ORDER BY created_at DESC, id DESC LIMIT 100`
    return { items: rows.map((s) => ({ id: s.id, reportId: s.report_id, recipientType: 'link', recipientName: null, url: null, expiresAt: s.expires_at.toISOString(), status: this.status(s, now), viewCount: s.view_count, createdAt: s.created_at.toISOString() })) }
  }

  async revokeShare(actorId: string, shareId: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const [s] = await tx.$queryRaw<{ owner: string; revoked: boolean }[]>`SELECT shared_by::text AS owner, (revoked_at IS NOT NULL) AS revoked FROM report_shares WHERE id = ${shareId}::uuid FOR UPDATE`
      if (!s || s.owner !== actorId) throw notFound()
      if (s.revoked) return // revoking again changes nothing
      await tx.$executeRaw`UPDATE report_shares SET revoked_at = ${this.clock.now()} WHERE id = ${shareId}::uuid`
      await this.audit.record({ action: 'report.share.revoked', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: actorId, resourceType: 'report_share', resourceId: shareId, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
    })
  }

  /**
   * Public read by token. Unknown or revoked ⇒ 404 (the two are indistinguishable); expired ⇒ 410; a suspended or deleting owner ⇒ 404.
   * Rate limited per source address so a token cannot be guessed. The token is never logged or audited; the share id is.
   */
  async viewShared(token: string, ctx: RequestContext): Promise<ReportView> {
    await this.limiter.consume(RATE_LIMITS.reportShareViewPerIp, ctx.ipHash ?? 'unknown')
    return this.prisma.$transaction(async (tx) => {
      const [s] = await tx.$queryRaw<(SRow & { owner: string; owner_status: string })[]>`
        SELECT s.id::text, s.report_id::text, s.expires_at, s.revoked_at, s.view_count, s.created_at, s.shared_by::text AS owner, u.status AS owner_status
        FROM report_shares s JOIN users u ON u.id = s.shared_by WHERE s.link_token_hash = ${sha256(token)} FOR UPDATE OF s`
      if (!s || s.revoked_at) throw notFound()
      const now = this.clock.now()
      if (s.expires_at.getTime() <= now.getTime()) throw new AppError('SHARE_EXPIRED')
      if (s.owner_status !== 'active') throw notFound()
      const r = await this.load(tx, s.report_id)
      if (!r) throw notFound()
      const view = await this.shown(tx, r, true)
      await tx.$executeRaw`UPDATE report_shares SET view_count = view_count + 1, last_viewed_at = ${now} WHERE id = ${s.id}::uuid`
      await this.audit.record({ action: 'report.share.viewed', outcome: 'allowed', actorType: 'anonymous', subjectUserId: s.owner, resourceType: 'report_share', resourceId: s.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { sections: view.sections.length, excluded: view.excluded.length } }, tx)
      return view
    })
  }
}

