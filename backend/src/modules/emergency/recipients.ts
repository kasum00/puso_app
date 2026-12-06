import type { Tx } from '../../infra/prisma/prisma.service'
import type { AccessPolicy } from '../access'

export type RecipientSource = 'grant' | 'contact'
export interface Recipient { userId: string; source: RecipientSource }

/**
 * Is `userId` currently a registered emergency contact of `subjectId`? Registered = the subject listed them, they are an active
 * PUSO account, and they still have an active family relationship with the subject (in either direction). A phone number alone is
 * never enough: an external number is not a PUSO account and cannot receive an in-app notification.
 */
export async function isLinkedContact(tx: Tx, subjectId: string, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT 1 AS n FROM emergency_contacts c
    JOIN users cu ON cu.id = c.contact_user_id AND cu.status = 'active'
    JOIN users su ON su.id = c.user_id AND su.status = 'active'
    WHERE c.user_id = ${subjectId}::uuid AND c.contact_user_id = ${userId}::uuid
      AND EXISTS (SELECT 1 FROM care_relationships r WHERE r.status = 'active'
                  AND ((r.viewer_user_id = c.user_id AND r.subject_user_id = c.contact_user_id) OR (r.viewer_user_id = c.contact_user_id AND r.subject_user_id = c.user_id)))
    LIMIT 1`
  return rows.length > 0
}

/**
 * Who is told when `subjectId` activates SOS. The union of two DIFFERENT things (never assumed to be the same, never implying each other):
 *   grant   — holds an active `sos` grant today (AccessPolicy decides, so expiry, revocation and consent withdrawal are honoured);
 *   contact — the subject registered them as an emergency contact. They get a limited notification and may acknowledge; they get
 *             no health data and no location from being a contact.
 * A family relationship alone is neither.
 */
export async function resolveRecipients(tx: Tx, policy: AccessPolicy, subjectId: string): Promise<Recipient[]> {
  const out = new Map<string, Recipient>()
  for (const userId of await policy.granteesFor(subjectId, 'sos_event', tx)) out.set(userId, { userId, source: 'grant' })
  const contacts = await tx.emergencyContact.findMany({ where: { userId: subjectId, contactUserId: { not: null } }, select: { contactUserId: true } })
  for (const c of contacts) {
    const id = c.contactUserId
    if (id && !out.has(id) && (await isLinkedContact(tx, subjectId, id))) out.set(id, { userId: id, source: 'contact' })
  }
  out.delete(subjectId)
  return [...out.values()]
}
