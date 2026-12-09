import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AppError } from '../../common/errors/app-error'
import { Clock } from '../../common/time/clock'
import { type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy, type ResourceType, type Scope } from '../access'
import type { RequestContext } from '../auth'
import { AdherenceService, addDays, daysBetween, isValidTimeZone, localDateOf, startOfLocalDay } from '../medications'
import { ConsentService } from '../consent'
import { LifestyleReportService } from '../lifestyle'
import { GoalsService } from '../programs'
import type { ReportSectionCode } from './schemas'

export const GENERATOR_VERSION = 'report-v1'
export const MAX_REPORT_DAYS = 366
const ADHERENCE_MAX_DAYS = 92

export interface ReportSection { code: ReportSectionCode; title: string; memberId: string; scope: Scope; data: Record<string, unknown> }
export interface Excluded { memberId: string; scope: Scope }
export interface BuiltReport { period: { from: string; to: string }; timeZone: string; members: string[]; sections: ReportSection[]; excluded: Excluded[] }

/** What each section needs to be shown for a member: the policy resource it reads (and therefore the scope). */
export const SECTION_META: Record<ReportSectionCode, { title: string; resource: ResourceType; scope: Scope }> = {
  vitals: { title: 'Chỉ số sức khỏe', resource: 'vital_series', scope: 'vitals' },
  medications: { title: 'Thuốc và tuân thủ', resource: 'medication', scope: 'meds' },
  appointments: { title: 'Lịch hẹn', resource: 'appointment', scope: 'appointments' },
  records: { title: 'Hồ sơ y tế', resource: 'health_record', scope: 'records' },
  goals: { title: 'Mục tiêu', resource: 'goal', scope: 'summary' },
  // Phase 37 (BD-104): opt-in, never in the default set. The two groups keep the scopes apart: `lifestyle` never opens the stress/substance/social pillars.
  lifestyle: { title: 'Lối sống (tự khai)', resource: 'lifestyle_entry', scope: 'lifestyle' },
  lifestyle_sensitive: { title: 'Lối sống riêng tư (tự khai)', resource: 'lifestyle_sensitive_entry', scope: 'lifestyle_sensitive' },
}
const ALL: ReportSectionCode[] = ['vitals', 'medications', 'appointments', 'records', 'goals']
/** A public link holder is anonymous: the private pillars are never shown to one, and the others only while the owner's consent is current. */
const LINK_NEVER: ReportSectionCode[] = ['lifestyle_sensitive']
const LIST_CAP = 50

/**
 * Builds a report from data the viewer may read RIGHT NOW. The permission is decided per member and per section by the same AccessPolicy
 * as every other read; a section that is not allowed is not "empty", it is listed in `excluded`. Sections never contain file links,
 * free-text notes or record bodies. Whatever is missing is said so (`available: false` / `note` / `rate: null`) instead of being filled in.
 */
@Injectable()
export class ReportBuilder {
  constructor(private readonly policy: AccessPolicy, private readonly clock: Clock, private readonly adherence: AdherenceService, private readonly goals: GoalsService, private readonly lifestyle: LifestyleReportService, private readonly consent: ConsentService) {}

  async timeZoneOf(tx: Tx, userId: string): Promise<string> {
    const u = await tx.user.findUnique({ where: { id: userId }, select: { timeZone: true } })
    return u && isValidTimeZone(u.timeZone) ? u.timeZone : 'Asia/Ho_Chi_Minh'
  }

  period(from: string | undefined, to: string | undefined, tz: string, days?: number): { from: string; to: string } {
    const today = localDateOf(this.clock.now(), tz)
    const hi = to ?? today
    const lo = from ?? addDays(hi, -((days ?? 30) - 1))
    if (lo > hi) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'from', message: 'from must not be after to' }] })
    if (daysBetween(lo, hi) + 1 > MAX_REPORT_DAYS) throw new AppError('RANGE_TOO_LARGE', `At most ${MAX_REPORT_DAYS} days.`)
    return { from: lo, to: hi }
  }

  async build(tx: Tx, actorId: string, kind: 'personal' | 'family', range: { from?: string; to?: string; days?: number }, memberIds: string[] | undefined, codes: ReportSectionCode[] | undefined, ctx: RequestContext): Promise<BuiltReport> {
    const tz = await this.timeZoneOf(tx, actorId)
    const period = this.period(range.from, range.to, tz, range.days)
    let members = [actorId]
    if (kind === 'family') {
      const rel = (await this.policy.effectiveAccess(actorId, undefined, tx)).map((a) => a.subjectId)
      if (memberIds) {
        const wanted = memberIds.map((m) => m.toLowerCase())
        const unknown = wanted.filter((m) => m !== actorId && !rel.includes(m))
        // A stranger and a non-existent id are the same answer.
        if (unknown.length > 0) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'memberIds', message: 'Unknown member' }] })
        members = [...new Set(wanted)]
      } else members = [actorId, ...rel]
    } else if (memberIds && memberIds.some((m) => m.toLowerCase() !== actorId)) {
      throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'memberIds', message: 'A personal report covers only you' }] })
    }
    const lo = startOfLocalDay(period.from, tz)
    const hi = startOfLocalDay(addDays(period.to, 1), tz)
    const sections: ReportSection[] = []
    const excluded: Excluded[] = []
    for (const memberId of members) {
      for (const code of codes ?? ALL) {
        const meta = SECTION_META[code]
        const req = { actorId, subjectId: memberId, action: 'read', resourceType: meta.resource } as const
        const d = await this.policy.decide(req, tx)
        if (d.effect === 'deny') {
          if (d.reason === 'actor_inactive') throw new AppError('UNAUTHENTICATED')
          if (!excluded.some((e) => e.memberId === memberId && e.scope === meta.scope)) excluded.push({ memberId, scope: meta.scope })
          continue
        }
        await this.policy.auditRead(req, d, ctx, tx)
        sections.push({ code, title: meta.title, memberId, scope: meta.scope, data: await this.data(tx, code, memberId, lo, hi, tz) })
      }
    }
    return { period, timeZone: tz, members, sections, excluded }
  }

  /** Sharing a snapshot that holds lifestyle data by link needs the owner's CURRENT lifestyle consent (checked again at every view). */
  async assertLinkShareable(tx: Tx, ownerId: string, stored: unknown): Promise<void> {
    if (Array.isArray(stored) && (stored as ReportSection[]).some((s) => s.code === 'lifestyle') && !(await this.consent.hasCurrent(ownerId, 'lifestyle_self_report', tx))) {
      throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'lifestyle_self_report' })
    }
  }

  /** Re-checks a stored snapshot against the owner's CURRENT access: a section the owner can no longer read disappears and is listed. */
  async refilter(tx: Tx, ownerId: string, stored: ReportSection[], excluded: Excluded[], viaLink = false): Promise<{ sections: ReportSection[]; excluded: Excluded[] }> {
    const keep: ReportSection[] = []
    const isLife = (c: string): boolean => c === 'lifestyle' || c === 'lifestyle_sensitive'
    const out = excluded.filter((e) => !(viaLink && (e.scope === 'lifestyle' || e.scope === 'lifestyle_sensitive'))) // a link holder never learns that lifestyle sections exist
    const consented = viaLink && stored.some((s) => s.code === 'lifestyle') ? await this.consent.hasCurrent(ownerId, 'lifestyle_self_report', tx) : true
    for (const s of stored) {
      const meta = SECTION_META[s.code]
      if (viaLink && isLife(s.code) && (LINK_NEVER.includes(s.code) || !consented)) continue
      const d = await this.policy.decide({ actorId: ownerId, subjectId: s.memberId, action: 'read', resourceType: meta.resource }, tx)
      if (d.effect === 'allow') keep.push(s)
      else if (!out.some((e) => e.memberId === s.memberId && e.scope === meta.scope)) out.push({ memberId: s.memberId, scope: meta.scope })
    }
    return { sections: keep, excluded: out }
  }

  private async data(tx: Tx, code: ReportSectionCode, subjectId: string, lo: Date, hi: Date, tz: string): Promise<Record<string, unknown>> {
    const from = localDateOf(lo, tz)
    const to = localDateOf(new Date(hi.getTime() - 1), tz)
    switch (code) {
      case 'vitals': {
        const rows = await tx.$queryRaw<{ metric: string; variant: string; days: number; samples: number; min: number | null; max: number | null; avg: number | null; last: number | null; last2: number | null }[]>`
          SELECT metric, variant, count(*)::int AS days, sum(sample_count)::int AS samples, min(min_value)::float8 AS min, max(max_value)::float8 AS max,
                 (sum(avg_value * used_count) / NULLIF(sum(used_count), 0))::float8 AS avg,
                 (array_agg(last_value ORDER BY local_date DESC))[1]::float8 AS last, (array_agg(last_value2 ORDER BY local_date DESC))[1]::float8 AS last2
          FROM measurement_rollups_daily WHERE subject_user_id = ${subjectId}::uuid AND local_date >= ${from}::date AND local_date <= ${to}::date
          GROUP BY metric, variant ORDER BY metric, variant`
        return {
          available: rows.length > 0, metrics: rows.map((r) => ({ metric: r.metric, ...(r.variant ? { variant: r.variant } : {}), days: r.days, samples: r.samples, min: r.min, max: r.max, average: r.avg === null ? null : Math.round(r.avg * 100) / 100, latest: r.last, ...(r.last2 !== null ? { latestSecond: r.last2 } : {}) })),
          note: rows.length > 0 ? 'Summarised from daily figures; the most recent hours may not be included yet. No normal range or judgement is applied.' : 'No measurements in this period.',
        }
      }
      case 'medications': {
        const meds = await tx.$queryRaw<{ name: string; dose: string | null }[]>`SELECT name, dose_text AS dose FROM medications WHERE subject_user_id = ${subjectId}::uuid AND active ORDER BY name, id LIMIT ${LIST_CAP}`
        const cap = new Date(hi.getTime() - ADHERENCE_MAX_DAYS * 86_400_000)
        const truncated = lo < cap
        const a = await this.adherence.summarize(tx, subjectId, truncated ? cap : lo, hi, tz, this.clock.now())
        return {
          available: meds.length > 0, active: meds, // names exactly as the person entered them
          adherence: { taken: a.taken, scheduled: a.scheduled, rate: a.rate, skipped: a.skipped, unconfirmed: a.unconfirmed, pending: a.pending, upcoming: a.upcoming, windowDays: a.windowDays, from: a.from, to: a.to, formula: a.formula },
          note: a.rate === null ? 'There is not enough confirmed or unconfirmed dose data in this period to compute an adherence rate.' : 'Unconfirmed doses are doses with no confirmation; they are not proof that the medication was not taken.',
          ...(truncated ? { truncatedTo: `last ${ADHERENCE_MAX_DAYS} days` } : {}),
        }
      }
      case 'appointments': {
        const rows = await tx.$queryRaw<{ starts_at: Date; status: string; provider: string }[]>`
          SELECT a.starts_at, a.status, p.name AS provider FROM appointments a JOIN healthcare_providers p ON p.id = a.provider_id
          WHERE a.patient_user_id = ${subjectId}::uuid AND a.starts_at >= ${lo} AND a.starts_at < ${hi} ORDER BY a.starts_at DESC, a.id DESC LIMIT ${LIST_CAP}`
        return { available: rows.length > 0, items: rows.map((r) => ({ startsAt: r.starts_at.toISOString(), status: r.status, providerName: r.provider })), note: rows.length === 0 ? 'No appointment requests in this period.' : 'Appointments are requests recorded in PUSO; a provider may not have confirmed them.' }
      }
      case 'records': {
        const rows = await tx.$queryRaw<{ kind: string; title: string; recorded_at: Date; provider_name: string | null; origin: string; verification: string }[]>`
          SELECT kind, title, recorded_at, provider_name, origin, verification FROM health_records WHERE subject_user_id = ${subjectId}::uuid AND deleted_at IS NULL AND recorded_at >= ${lo} AND recorded_at < ${hi} ORDER BY recorded_at DESC, id DESC LIMIT ${LIST_CAP}`
        return { available: rows.length > 0, items: rows.map((r) => ({ type: r.kind, title: r.title, recordedAt: r.recorded_at.toISOString(), providerName: r.provider_name, origin: r.origin, verification: r.verification })), note: rows.length === 0 ? 'No records in this period.' : 'Titles and dates only: no file or document content. Uploaded documents are unverified.' }
      }
      case 'lifestyle': case 'lifestyle_sensitive': return this.lifestyle.section(tx, subjectId, code, from, to)
      case 'goals': {
        const g = await this.goals.forReport(tx, subjectId)
        return { available: g.length > 0, items: g.map((x) => ({ title: x.title, status: x.status, target: x.target, progress: x.progress })), note: g.length === 0 ? 'No goals.' : 'Progress counts only the check-ins the person recorded for the current day or week.' }
      }
    }
  }
}

export const jsonb = (v: unknown): Prisma.Sql => Prisma.sql`${JSON.stringify(v)}::jsonb`
