import { Injectable } from '@nestjs/common'
import { notFound } from '../../common/errors/app-error'
import { PrismaService } from '../../infra/prisma/prisma.service'
import { AccessPolicy, type Scope } from '../access'
import type { RequestContext } from '../auth'

export interface MedicalCardView {
  memberId: string
  fullName: string
  birthDate: string | null
  bloodType: string | null
  conditions: string[]
  allergies: string[]
  medications: { name: string; dose: string | null }[]
  emergencyContacts: { id: string; name: string; phone: string; relation: string | null; priority: number; linkedUserId: string | null }[]
  preferredProvider: null
  /** `none_known` = the person declared no conditions; `not_provided` = never answered. Never turned into an invented value. */
  medicalHistoryDeclaration: 'not_provided' | 'none_known' | 'provided'
  redacted: Scope[]
}

/**
 * The emergency card (screens 13, 13c). It is assembled ONLY from what the person already entered themselves in Phase 20
 * (profile, blood type, medical history) and their own emergency contacts. Nothing is invented, inferred or completed, and every
 * value is self-reported — the card never says "verified".
 *
 * Not public: the owner reads it, and so does someone holding an active `sos` grant. Conditions and allergies are medical history,
 * so they additionally need the `records` scope; without it they are returned empty and `records` is listed in `redacted`.
 * Active medications need the `meds` scope for anyone but the owner (otherwise `[]` and `meds` is listed in `redacted`); the preferred provider is `null` until the directory does
 * (Phase 26). Reading someone else's card is written to their access log.
 */
@Injectable()
export class MedicalCardService {
  constructor(private readonly prisma: PrismaService, private readonly policy: AccessPolicy) {}

  async get(actor: string, subject: string, ctx: RequestContext): Promise<MedicalCardView> {
    return this.prisma.$transaction(async (tx) => {
      const req = { actorId: actor, subjectId: subject, action: 'read', resourceType: 'medical_card', resourceId: subject } as const
      const decision = await this.policy.authorize(req, ctx, tx)
      const profile = await tx.userProfile.findUnique({ where: { userId: subject } })
      if (!profile) throw notFound()
      const hp = await tx.healthProfile.findUnique({ where: { userId: subject } })

      const redacted: Scope[] = []
      let conditions: string[] = []
      let allergies: string[] = []
      const historyOk = (await this.policy.decide({ actorId: actor, subjectId: subject, action: 'read', resourceType: 'medical_history', resourceId: subject }, tx)).effect === 'allow'
      if (historyOk) {
        const items = await tx.medicalHistoryItem.findMany({ where: { userId: subject, deletedAt: null, category: { in: ['condition', 'allergy'] } }, orderBy: { recordedAt: 'asc' } })
        conditions = items.filter((i) => i.category === 'condition').map((i) => i.label)
        allergies = items.filter((i) => i.category === 'allergy').map((i) => i.label)
      } else redacted.push('records')

      // Active medications only, name + the dose text exactly as the person entered it. Someone else needs the `meds` scope (an `sos` grant alone is not enough).
      let medications: MedicalCardView['medications'] = []
      const medsOk = (await this.policy.decide({ actorId: actor, subjectId: subject, action: 'read', resourceType: 'medication', resourceId: subject }, tx)).effect === 'allow'
      if (medsOk) {
        medications = (await tx.$queryRaw<{ name: string; dose_text: string | null }[]>`SELECT name, dose_text FROM medications WHERE subject_user_id = ${subject}::uuid AND active ORDER BY created_at, id`).map((m) => ({ name: m.name, dose: m.dose_text }))
      } else redacted.push('meds')

      const contacts = await tx.emergencyContact.findMany({ where: { userId: subject }, orderBy: { priority: 'asc' } })
      await this.policy.auditRead(req, decision, ctx, tx)
      return {
        memberId: subject,
        fullName: profile.fullName,
        birthDate: profile.birthDate ? profile.birthDate.toISOString().slice(0, 10) : null,
        bloodType: hp?.bloodType && hp.bloodType !== 'unknown' ? hp.bloodType : null,
        conditions, allergies, medications,
        emergencyContacts: contacts.map((c) => ({ id: c.id, name: c.name, phone: c.phoneE164, relation: c.relationLabel || null, priority: c.priority, linkedUserId: c.contactUserId })),
        preferredProvider: null,
        medicalHistoryDeclaration: (hp?.medicalHistoryStatus as MedicalCardView['medicalHistoryDeclaration'] | null | undefined) ?? 'not_provided',
        redacted,
      }
    })
  }
}
