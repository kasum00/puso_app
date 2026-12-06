import { Injectable } from '@nestjs/common'
import { AuditService } from '../../common/audit/audit.service'
import { AppError } from '../../common/errors/app-error'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import { normalizePhone, type RequestContext } from '../auth'
import type { EmergencyContactListBody } from './schemas'

export interface EmergencyContactView { id: string; name: string; phone: string; relation: string | null; priority: number; linkedUserId: string | null }

const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', undefined, { errors: [{ path, message }] })

/**
 * The owner's own emergency-contact list (at most 5). Only the owner can read or change it: a family member with an `sos` grant
 * is told about an SOS, but never gets the list from here.
 *
 * `linkedUserId` marks a contact that is also a PUSO account. It is accepted only for an active account that ALREADY has an active
 * family relationship with the owner, so this endpoint can never be used to find out whether a phone number or user id is
 * registered. A contact without a link is external: there is no SMS provider (BD-13/BD-26), so it is stored but cannot be notified,
 * and the SOS timeline says so.
 */
@Injectable()
export class EmergencyContactsService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly audit: AuditService) {}

  private view(c: { id: string; name: string; phoneE164: string; relationLabel: string; priority: number; contactUserId: string | null }): EmergencyContactView {
    return { id: c.id, name: c.name, phone: c.phoneE164, relation: c.relationLabel || null, priority: c.priority, linkedUserId: c.contactUserId }
  }

  async list(actor: string, ctx: RequestContext): Promise<{ items: EmergencyContactView[] }> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId: actor, subjectId: actor, action: 'read', resourceType: 'sos_event' }, ctx, tx)
      const rows = await tx.emergencyContact.findMany({ where: { userId: actor }, orderBy: { priority: 'asc' } })
      return { items: rows.map((r) => this.view(r)) }
    })
  }

  /** Replaces the whole list atomically. */
  async replace(actor: string, body: EmergencyContactListBody, ctx: RequestContext): Promise<{ items: EmergencyContactView[] }> {
    return this.prisma.$transaction(async (tx) => {
      await this.policy.authorize({ actorId: actor, subjectId: actor, action: 'write', resourceType: 'sos_event' }, ctx, tx)
      const me = await tx.user.findUnique({ where: { id: actor }, select: { phoneE164: true } })
      const existing = new Set((await tx.emergencyContact.findMany({ where: { userId: actor }, select: { id: true } })).map((c) => c.id))

      const phones = new Set<string>()
      const priorities = new Set<number>()
      const rows: { id?: string; name: string; phone: string; relation: string; priority: number; contactUserId: string | null }[] = []
      for (const [i, item] of body.items.entries()) {
        const phone = normalizePhone(item.phone)
        if (!phone) throw invalid(`items.${i}.phone`, 'Phone number is not valid.')
        if (phone === me?.phoneE164) throw invalid(`items.${i}.phone`, 'You cannot list your own number.')
        if (phones.has(phone)) throw invalid(`items.${i}.phone`, 'This number is listed twice.')
        phones.add(phone)
        const priority = item.priority ?? i + 1
        if (priorities.has(priority)) throw invalid(`items.${i}.priority`, 'Two contacts share a priority.')
        priorities.add(priority)

        let contactUserId: string | null = null
        if (item.linkedUserId) {
          const id = item.linkedUserId.toLowerCase()
          if (id === actor) throw invalid(`items.${i}.linkedUserId`, 'You cannot list yourself.')
          // Same answer for "no such user", "inactive" and "not related": nothing here confirms that an account exists.
          const ok = await tx.$queryRaw<{ n: number }[]>`
            SELECT 1 AS n FROM users u WHERE u.id = ${id}::uuid AND u.status = 'active'
              AND EXISTS (SELECT 1 FROM care_relationships r WHERE r.status = 'active'
                          AND ((r.viewer_user_id = ${actor}::uuid AND r.subject_user_id = u.id) OR (r.viewer_user_id = u.id AND r.subject_user_id = ${actor}::uuid))) LIMIT 1`
          if (ok.length === 0) throw invalid(`items.${i}.linkedUserId`, 'This account cannot be linked as a contact.')
          contactUserId = id
        }
        // An id from another user's list is ignored, never adopted: a contact id is not a way to reach someone else's row.
        const keep = item.id && existing.has(item.id.toLowerCase()) ? item.id.toLowerCase() : undefined
        rows.push({ id: keep, name: item.name, phone, relation: item.relation ?? '', priority, contactUserId })
      }

      await tx.emergencyContact.deleteMany({ where: { userId: actor } })
      const out: EmergencyContactView[] = []
      for (const r of rows) {
        const c = await tx.emergencyContact.create({ data: { ...(r.id ? { id: r.id } : {}), userId: actor, contactUserId: r.contactUserId, name: r.name, phoneE164: r.phone, relationLabel: r.relation, priority: r.priority } })
        out.push(this.view(c))
      }
      await this.audit.record({
        action: 'emergency.contacts.replaced', outcome: 'allowed', actorType: 'user', actorUserId: actor, subjectUserId: actor, resourceType: 'emergency_contact',
        scope: 'contact', requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { count: out.length },
      }, tx)
      return { items: out.sort((a, b) => a.priority - b.priority) }
    })
  }
}
