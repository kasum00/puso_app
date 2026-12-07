import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { OutboxService } from '../../common/outbox/outbox.service'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { addDays, daysBetween, isValidTimeZone, localDateOf } from '../medications'
import type { EnrollmentActionPatchBody, EnrollmentCreateBody, EnrollmentListQuery } from './schemas'

export interface ProgramView { id: string; code: string; title: string; summary: string; weeks: number; contentStatus: 'approved' | 'draft'; reviewedBy: string | null }
export interface ProgramDetailView extends ProgramView { weekPlan: { week: number; actions: { id: string; title: string }[] }[] }
export interface EnrollmentView {
  id: string; programId: string; programTitle: string; memberId: string; status: 'active' | 'completed' | 'withdrawn'; startDate: string; currentWeek: number; progress: number
  actions: { id: string; week: number; title: string; done: boolean }[]
}

interface PRow { id: string; code: string; title: string; summary: string | null; total_weeks: number; plan: unknown; content_status: string; clinical_owner: string | null }
interface ERow { id: string; program_id: string; title: string; subject: string; status: EnrollmentView['status']; started_on: Date; total_weeks: number }
interface ARow { id: string; enrollment_id: string; week: number; title: string; done: boolean }
type PlanWeek = { week: number; actions: { id: string; title: string }[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Plan content is stored JSON; only well-formed weeks/actions are ever shown or copied (a malformed row is skipped, not repaired or guessed). */
export function parsePlan(plan: unknown, totalWeeks: number): PlanWeek[] {
  if (!Array.isArray(plan)) return []
  const out: PlanWeek[] = []
  for (const w of plan as { week?: unknown; actions?: unknown }[]) {
    if (typeof w.week !== 'number' || !Number.isInteger(w.week) || w.week < 1 || w.week > totalWeeks || !Array.isArray(w.actions)) continue
    const actions = (w.actions as { id?: unknown; title?: unknown }[]).filter((a) => typeof a.id === 'string' && UUID.test(a.id) && typeof a.title === 'string' && a.title.length > 0 && a.title.length <= 300).map((a) => ({ id: (a.id as string).toLowerCase(), title: a.title as string }))
    out.push({ week: w.week, actions })
  }
  return out.sort((a, b) => a.week - b.week)
}

const pview = (r: PRow): ProgramView => ({ id: r.id, code: r.code, title: r.title, summary: r.summary ?? '', weeks: r.total_weeks, contentStatus: r.content_status === 'approved' ? 'approved' : 'draft', reviewedBy: r.clinical_owner })

/**
 * Prevention programmes (BD-67). The approved-content registry starts EMPTY and nothing in the API can approve content: approval is a clinical
 * review outside the application, enforced by the database (`approved` needs an owner and a date and never changes again). Only approved
 * programmes can be listed or joined; draft/synthetic content appears only with CATALOG_FIXTURE_MODE (refused in staging/production).
 * Enrolling copies the actions into the person's own rows, so retiring a programme later never rewrites their plan.
 */
@Injectable()
export class ProgramsService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService, private readonly outbox: OutboxService, private readonly clock: Clock, @Inject(ENV) private readonly env: Env) {}

  /** What the catalogue may show: approved real content; plus draft fixtures in development/test only. */
  private listable(): Prisma.Sql {
    return this.env.CATALOG_FIXTURE_MODE
      ? Prisma.sql`(p.content_status = 'approved' OR (p.source = 'synthetic_fixture' AND p.content_status IN ('draft', 'medical_review')))`
      : Prisma.sql`(p.content_status = 'approved' AND p.source = 'puso_entered')`
  }

  async catalog(): Promise<{ items: ProgramView[] }> {
    const rows = await this.prisma.$queryRaw<PRow[]>`SELECT p.id::text, p.code, p.title, p.summary, p.total_weeks, p.plan, p.content_status, p.clinical_owner FROM prevention_programs p WHERE ${this.listable()} ORDER BY p.title, p.id`
    return { items: rows.map(pview) }
  }

  async program(id: string): Promise<ProgramDetailView> {
    const [r] = await this.prisma.$queryRaw<PRow[]>`SELECT p.id::text, p.code, p.title, p.summary, p.total_weeks, p.plan, p.content_status, p.clinical_owner FROM prevention_programs p WHERE p.id = ${id}::uuid AND ${this.listable()}`
    if (!r) throw notFound()
    return { ...pview(r), weekPlan: parsePlan(r.plan, r.total_weeks) }
  }

  private async tz(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  async enroll(actorId: string, programId: string, body: EnrollmentCreateBody, ctx: RequestContext): Promise<EnrollmentView> {
    const subjectId = body.memberId === 'me' ? actorId : body.memberId.toLowerCase()
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.policy.authorize({ actorId, subjectId, action: 'write', resourceType: 'program_enrollment' }, ctx, tx) // only the person enrols themself
        const [p] = await tx.$queryRaw<PRow[]>`SELECT p.id::text, p.code, p.title, p.summary, p.total_weeks, p.plan, p.content_status, p.clinical_owner FROM prevention_programs p WHERE p.id = ${programId}::uuid AND ${this.listable()}`
        if (!p) throw notFound()
        if (!this.joinable_ok(p)) throw new AppError('INVALID_STATE_TRANSITION', 'This programme content is not approved; it cannot be joined.')
        if (!body.consentConfirmed) throw new AppError('CONSENT_REQUIRED', 'Enrolment needs the person\'s explicit confirmation.')
        const now = this.clock.now()
        const today = localDateOf(now, await this.tz(tx, subjectId))
        const start = body.startDate ?? today
        if (start < today || start > addDays(today, 30)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'startDate', message: 'Start between today and 30 days ahead' }] })
        const plan = parsePlan(p.plan, p.total_weeks)
        const [e] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO program_enrollments (program_id, subject_user_id, enrolled_by, started_on, consent_recorded_at) VALUES (${programId}::uuid, ${subjectId}::uuid, ${actorId}::uuid, ${start}::date, ${now}) RETURNING id::text`
        const id = (e as { id: string }).id
        for (const w of plan) for (const a of w.actions) await tx.$executeRaw`INSERT INTO enrollment_actions (enrollment_id, program_action_id, week, title) VALUES (${id}::uuid, ${a.id}::uuid, ${w.week}, ${a.title}) ON CONFLICT DO NOTHING`
        await this.outbox.add(tx, 'programs.enrollment.created', { enrollmentId: id, subjectId })
        await this.audit.record({ action: 'program.enrolled', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'program_enrollment', resourceId: id, scope: 'summary', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { programId } }, tx)
        return (await this.loadMany(tx, [id]))[0] as EnrollmentView
      })
    } catch (e) {
      if (e instanceof Error && /23505|duplicate key/i.test(e.message)) throw new AppError('CONFLICT', 'You are already enrolled in this programme.')
      throw e
    }
  }
  private joinable_ok(p: PRow): boolean { return p.content_status === 'approved' }

  private async loadMany(tx: Tx, ids: string[]): Promise<EnrollmentView[]> {
    if (ids.length === 0) return []
    const es = await tx.$queryRaw<ERow[]>`
      SELECT e.id::text, e.program_id::text, p.title, e.subject_user_id::text AS subject, e.status, e.started_on, p.total_weeks
      FROM program_enrollments e JOIN prevention_programs p ON p.id = e.program_id WHERE e.id = ANY (${ids}::uuid[]) ORDER BY e.started_on DESC, e.id DESC`
    const as = await tx.$queryRaw<ARow[]>`SELECT a.id::text, a.enrollment_id::text, a.week, a.title, (a.done_at IS NOT NULL) AS done FROM enrollment_actions a WHERE a.enrollment_id = ANY (${ids}::uuid[]) ORDER BY a.week, a.title, a.id`
    const now = this.clock.now()
    const out: EnrollmentView[] = []
    for (const e of es) {
      const acts = as.filter((a) => a.enrollment_id === e.id)
      const tz = await this.tz(tx, e.subject)
      const start = e.started_on.toISOString().slice(0, 10)
      const week = Math.min(e.total_weeks, Math.max(1, Math.floor(daysBetween(start, localDateOf(now, tz)) / 7) + 1))
      out.push({
        id: e.id, programId: e.program_id, programTitle: e.title, memberId: e.subject, status: e.status, startDate: start, currentWeek: week,
        progress: acts.length === 0 ? 0 : Math.round((acts.filter((a) => a.done).length / acts.length) * 1000) / 1000,
        actions: acts.map((a) => ({ id: a.id, week: a.week, title: a.title, done: a.done })),
      })
    }
    return out
  }

  async list(actorId: string, q: EnrollmentListQuery, ctx: RequestContext): Promise<{ items: EnrollmentView[] }> {
    return this.prisma.$transaction(async (tx) => {
      const subjectId = !q.memberId || q.memberId === 'me' ? actorId : q.memberId.toLowerCase()
      const req = { actorId, subjectId, action: 'read', resourceType: 'program_enrollment' } as const
      const d = await this.policy.authorize(req, ctx, tx)
      const ids = await tx.$queryRaw<{ id: string }[]>`SELECT e.id::text FROM program_enrollments e WHERE e.subject_user_id = ${subjectId}::uuid ${q.status ? Prisma.sql`AND e.status = ${q.status}` : Prisma.empty} ORDER BY e.started_on DESC, e.id DESC LIMIT 100`
      await this.policy.auditRead(req, d, ctx, tx)
      return { items: await this.loadMany(tx, ids.map((r) => r.id)) }
    })
  }

  async get(actorId: string, id: string, ctx: RequestContext): Promise<EnrollmentView> {
    return this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<{ subject: string }[]>`SELECT subject_user_id::text AS subject FROM program_enrollments WHERE id = ${id}::uuid`
      if (!r) throw notFound()
      const req = { actorId, subjectId: r.subject, action: 'read', resourceType: 'program_enrollment', resourceId: id } as const
      await this.policy.auditRead(req, await this.policy.authorize(req, ctx, tx), ctx, tx)
      return (await this.loadMany(tx, [id]))[0] as EnrollmentView
    })
  }

  /** The subject marks an action done / not done. Finishing the last action completes the enrolment; undoing one re-opens it. */
  async setAction(actorId: string, enrollmentId: string, actionId: string, body: EnrollmentActionPatchBody, ctx: RequestContext): Promise<EnrollmentView> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [e] = await tx.$queryRaw<{ subject: string; status: string }[]>`SELECT subject_user_id::text AS subject, status FROM program_enrollments WHERE id = ${enrollmentId}::uuid FOR UPDATE`
        if (!e) throw notFound()
        await this.policy.authorize({ actorId, subjectId: e.subject, action: 'write', resourceType: 'program_enrollment', resourceId: enrollmentId }, ctx, tx)
        if (e.status === 'withdrawn') throw new AppError('INVALID_STATE_TRANSITION', 'A withdrawn enrolment cannot change.')
        const now = this.clock.now()
        const n = body.done
          ? await tx.$executeRaw`UPDATE enrollment_actions SET done_at = COALESCE(done_at, ${now}), done_by = COALESCE(done_by, ${actorId}::uuid) WHERE id = ${actionId}::uuid AND enrollment_id = ${enrollmentId}::uuid`
          : await tx.$executeRaw`UPDATE enrollment_actions SET done_at = NULL, done_by = NULL WHERE id = ${actionId}::uuid AND enrollment_id = ${enrollmentId}::uuid`
        if (n === 0) throw notFound()
        const [c] = await tx.$queryRaw<{ total: bigint; done: bigint }[]>`SELECT count(*) AS total, count(done_at) AS done FROM enrollment_actions WHERE enrollment_id = ${enrollmentId}::uuid`
        const finished = Number(c?.total ?? 0) > 0 && Number(c?.done) === Number(c?.total)
        const next = finished ? 'completed' : 'active'
        if (next !== e.status) await tx.$executeRaw`UPDATE program_enrollments SET status = ${next} WHERE id = ${enrollmentId}::uuid`
        await this.audit.record({ action: body.done ? 'program.action.done' : 'program.action.undone', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: e.subject, resourceType: 'program_enrollment', resourceId: enrollmentId, scope: 'summary', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
        return (await this.loadMany(tx, [enrollmentId]))[0] as EnrollmentView
      })
    } catch (err) {
      if (err instanceof Error && /23505|duplicate key/i.test(err.message)) throw new AppError('CONFLICT', 'Another active enrolment in this programme exists.')
      throw err
    }
  }
}
