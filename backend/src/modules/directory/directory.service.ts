import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AppError, notFound } from '../../common/errors/app-error'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService } from '../../infra/prisma/prisma.service'
import type { AvailabilityQuery, DoctorListQuery, ProviderListQuery } from './schemas'

export interface ProviderView {
  id: string; name: string; type: 'hospital' | 'clinic' | 'pharmacy' | 'other'; address: string | null; phone: string | null; departments: string[]
  distanceKm: number | null; rating: null; acceptsOnlineBooking: boolean; emergency: boolean
}
export interface DoctorView {
  id: string; name: string; title: string | null; providerId: string; specialty: string; yearsExperience: number | null; rating: null; languages: string[]; bio: string | null
}
export interface AvailabilityView {
  doctorId: string; source: 'partner' | 'manual_schedule' | 'none'; slots: { startsAt: string; endsAt: string; available: boolean }[]
}

interface PRow { id: string; name: string; provider_type: ProviderView['type']; address: string | null; phone: string | null; departments: string[]; lat: Prisma.Decimal | null; lng: Prisma.Decimal | null; accepts: boolean; emergency: boolean }
interface DRow { id: string; full_name: string; title: string | null; provider_id: string; specialty: string; experience_years: number | null; languages: string[]; bio: string | null }

const MAX_AVAILABILITY_DAYS = 31
const DEFAULT_AVAILABILITY_DAYS = 14

/** Kilometres between two points (haversine); only for display ordering hints, never medical or routing advice. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10
}

/**
 * Care directory (BD-64). The REAL registry is empty until PUSO staff enter verified entries; synthetic fixture rows are invisible unless
 * CATALOG_FIXTURE_MODE is on (refused in staging/production). Ratings do not exist (no source): the field is always `null`, never invented.
 * Readable by any signed-in user: the directory holds no personal data.
 */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService, private readonly clock: Clock, @Inject(ENV) private readonly env: Env) {}

  private visible(alias: string): Prisma.Sql {
    return this.env.CATALOG_FIXTURE_MODE ? Prisma.sql`TRUE` : Prisma.raw(`${alias}.source = 'puso_entered'`)
  }

  private cursor(c: string | undefined): { sort: string; id: string } | null {
    if (!c) return null
    const cur = decodeCursor(c)
    if (!/^[0-9a-f-]{36}$/.test(cur.id)) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
    return cur
  }

  async providers(q: ProviderListQuery): Promise<{ items: ProviderView[]; page: { nextCursor: string | null } }> {
    const cur = this.cursor(q.cursor)
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null
    const rows = await this.prisma.$queryRaw<PRow[]>`
      SELECT p.id::text, p.name, p.provider_type, p.address, p.phone, p.departments, p.lat, p.lng, p.accepts_online_booking AS accepts, p.emergency
      FROM healthcare_providers p
      WHERE p.active AND ${this.visible('p')}
        ${like ? Prisma.sql`AND p.name ILIKE ${like}` : Prisma.empty}
        ${q.type ? Prisma.sql`AND p.provider_type = ${q.type}` : Prisma.empty}
        ${q.department ? Prisma.sql`AND ${q.department} = ANY (p.departments)` : Prisma.empty}
        ${cur ? Prisma.sql`AND (p.name, p.id) > (${cur.sort}, ${cur.id}::uuid)` : Prisma.empty}
      ORDER BY p.name, p.id LIMIT ${q.limit + 1}`
    const more = rows.length > q.limit
    const page = more ? rows.slice(0, q.limit) : rows
    const last = page[page.length - 1]
    return {
      items: page.map((r) => this.provider(r, q.lat, q.lng)),
      page: { nextCursor: more && last ? encodeCursor({ sort: last.name, id: last.id }) : null },
    }
  }

  private provider(r: PRow, lat?: number, lng?: number): ProviderView {
    const has = lat !== undefined && lng !== undefined && r.lat !== null && r.lng !== null
    return {
      id: r.id, name: r.name, type: r.provider_type, address: r.address, phone: r.phone, departments: r.departments,
      distanceKm: has ? distanceKm(lat as number, lng as number, Number(r.lat), Number(r.lng)) : null, rating: null, acceptsOnlineBooking: r.accepts, emergency: r.emergency,
    }
  }

  async provider1(id: string): Promise<ProviderView> {
    const [r] = await this.prisma.$queryRaw<PRow[]>`
      SELECT p.id::text, p.name, p.provider_type, p.address, p.phone, p.departments, p.lat, p.lng, p.accepts_online_booking AS accepts, p.emergency
      FROM healthcare_providers p WHERE p.id = ${id}::uuid AND p.active AND ${this.visible('p')}`
    if (!r) throw notFound()
    return this.provider(r)
  }

  private doctor(r: DRow): DoctorView {
    return { id: r.id, name: r.full_name, title: r.title, providerId: r.provider_id, specialty: r.specialty, yearsExperience: r.experience_years, rating: null, languages: r.languages, bio: r.bio }
  }

  async doctors(q: DoctorListQuery): Promise<{ items: DoctorView[]; page: { nextCursor: string | null } }> {
    const cur = this.cursor(q.cursor)
    const like = q.q ? `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null
    const rows = await this.prisma.$queryRaw<DRow[]>`
      SELECT d.id::text, d.full_name, d.title, d.provider_id::text, d.specialty, d.experience_years, d.languages, d.bio
      FROM doctors d JOIN healthcare_providers p ON p.id = d.provider_id AND p.active AND ${this.visible('p')}
      WHERE d.active AND ${this.visible('d')}
        ${q.providerId ? Prisma.sql`AND d.provider_id = ${q.providerId}::uuid` : Prisma.empty}
        ${q.specialty ? Prisma.sql`AND d.specialty ILIKE ${q.specialty}` : Prisma.empty}
        ${like ? Prisma.sql`AND d.full_name ILIKE ${like}` : Prisma.empty}
        ${cur ? Prisma.sql`AND (d.full_name, d.id) > (${cur.sort}, ${cur.id}::uuid)` : Prisma.empty}
      ORDER BY d.full_name, d.id LIMIT ${q.limit + 1}`
    const more = rows.length > q.limit
    const page = more ? rows.slice(0, q.limit) : rows
    const last = page[page.length - 1]
    return { items: page.map((r) => this.doctor(r)), page: { nextCursor: more && last ? encodeCursor({ sort: last.full_name, id: last.id }) : null } }
  }

  async doctor1(id: string): Promise<DoctorView> {
    const [r] = await this.prisma.$queryRaw<DRow[]>`
      SELECT d.id::text, d.full_name, d.title, d.provider_id::text, d.specialty, d.experience_years, d.languages, d.bio
      FROM doctors d JOIN healthcare_providers p ON p.id = d.provider_id AND p.active AND ${this.visible('p')}
      WHERE d.id = ${id}::uuid AND d.active AND ${this.visible('d')}`
    if (!r) throw notFound()
    return this.doctor(r)
  }

  /**
   * Free slots, only if somebody ENTERED them. No slot rows ⇒ `source: 'none'` and an empty list (never a made-up grid). A slot is
   * `available: false` while a pending/confirmed request holds that doctor and instant.
   */
  async availability(doctorId: string, q: AvailabilityQuery): Promise<AvailabilityView> {
    await this.doctor1(doctorId) // 404 for a missing/hidden doctor
    const now = this.clock.now()
    const from = q.from ? new Date(q.from) : now
    const to = q.to ? new Date(q.to) : new Date(from.getTime() + DEFAULT_AVAILABILITY_DAYS * 86_400_000)
    if (from >= to) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'from', message: 'from must be before to' }] })
    if (to.getTime() - from.getTime() > MAX_AVAILABILITY_DAYS * 86_400_000) throw new AppError('RANGE_TOO_LARGE', `At most ${MAX_AVAILABILITY_DAYS} days.`)
    const rows = await this.prisma.$queryRaw<{ starts_at: Date; ends_at: Date; source: string; taken: boolean }[]>`
      SELECT s.starts_at, s.ends_at, s.source,
             EXISTS (SELECT 1 FROM appointments a WHERE a.doctor_id = s.doctor_id AND a.starts_at = s.starts_at AND a.status IN ('pending', 'confirmed')) AS taken
      FROM doctor_availability_slots s
      WHERE s.doctor_id = ${doctorId}::uuid AND s.starts_at >= ${from < now ? now : from} AND s.starts_at < ${to}
      ORDER BY s.starts_at`
    if (rows.length === 0) return { doctorId, source: 'none', slots: [] }
    return {
      doctorId, source: rows.some((r) => r.source === 'provider_feed') ? 'partner' : 'manual_schedule',
      slots: rows.map((r) => ({ startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), available: !r.taken })),
    }
  }
}
