import { permissionDenied } from '../../common/errors/app-error'
import type { Tx } from '../../infra/prisma/prisma.service'
import type { AccessPolicy } from './policy'
import type { ConsentService } from '../consent'

/** Templates delivered TO the subject about a request from a relative (`about_subject_id` = the sender). Anything else is visible under the ordinary scope rule. */
export const CARE_INBOUND_TEMPLATES = ['care.task_requested', 'care.nudge'] as const
export const CARE_TEMPLATE_CODES = ['care.task_requested', 'care.nudge', 'care.task_answered'] as const
export const CARE_CONSENT = 'lifestyle_family_checkin'

/**
 * May `senderId` ASK `subjectId` for something right now? One rule for every request (task, nudge) and for every read of one:
 * an active relationship, the subject's CURRENT `care_requests` grant (no read scope implies it; BD-102) and the subject's CURRENT
 * `lifestyle_family_checkin` consent. Revoking the grant or withdrawing the consent therefore takes effect on the very next call.
 */
export async function mayRequest(policy: AccessPolicy, consent: ConsentService, senderId: string, subjectId: string, tx: Tx): Promise<boolean> {
  if (senderId === subjectId) return false
  const d = await policy.decide({ actorId: senderId, subjectId, action: 'read', resourceType: 'care_request' }, tx)
  return d.effect === 'allow' && (await consent.hasCurrent(subjectId, CARE_CONSENT, tx))
}

/** Same answer for "no grant" and "no consent": the sender cannot tell which one the subject changed. */
export async function authorizeRequest(policy: AccessPolicy, consent: ConsentService, senderId: string, subjectId: string, ctx: Parameters<AccessPolicy['authorize']>[1], tx: Tx): Promise<void> {
  await policy.authorize({ actorId: senderId, subjectId, action: 'read', resourceType: 'care_request' }, ctx, tx) // 404 without a relationship, 403 without the grant
  if (!(await consent.hasCurrent(subjectId, CARE_CONSENT, tx))) throw permissionDenied(subjectId, 'care_requests')
}
