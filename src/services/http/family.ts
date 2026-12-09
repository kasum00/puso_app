/** `family` adapters beyond the member list (FRONTEND_API_MAPPING §3.3): invitations, viewer-side permissions, owner-side grants, access requests. */
import type { Services } from '../interfaces'
import type { AccessScope, CareKind, CareRequestRow, FamilyPermission, GrantRow, IncomingAccessRequest, InvitationRow, MemberId } from '@/types/domain'
import { SCOPES } from '@/services/access/policy'
import { ApiError, api, memberIds } from './client'
import { toE164 } from './index'

const mid = (m: MemberId) => memberIds.toApi(m)
interface Page<T> { items: T[] }
const ALL: AccessScope[] = SCOPES.map((s) => s.id)
const day = (iso?: string | null) => (iso ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' }).format(new Date(iso)) : '')
interface InvDto { id: string; relationLabel?: string; status: InvitationRow['status']; counterpartName?: string | null; expiresAt: string }
interface GrantDto { id: string; granteeType: string; granteeUserId?: string | null; granteeName?: string; scopes: AccessScope[]; level: 'read' | 'read_write'; expiresAt?: string | null }
interface ReqDto { id: string; requesterName: string; subjectId: string; scopes: AccessScope[]; message?: string | null; status: string; createdAt?: string }

interface CareDto { id: string; memberId: string; memberName: string | null; requesterId: string; requesterName: string | null; kind: CareKind; status: CareRequestRow['status']; dueAt: string | null; createdAt: string }
const dueDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' }).format(new Date(iso)) : '')

export const familyMore: Partial<Services['family']> = {
  async sendNudge(m, kind = 'general') { await api.postKeyed(`/members/${mid(m)}/nudges`, { kind }) },
  async listCareRequests(role) {
    const r = await api.get<Page<CareDto>>('/care-tasks', { role })
    return r.items.map((t) => ({ id: t.id, memberId: memberIds.toUi(t.memberId), memberName: t.memberName ?? '', requesterId: t.requesterId, requesterName: t.requesterName ?? '', kind: t.kind, status: t.status, dueLabel: dueDay(t.dueAt), createdLabel: day(t.createdAt) }))
  },
  async sendCareRequest({ memberId, kind, dueAt }) { await api.postKeyed('/care-tasks', { memberId: mid(memberId), kind, ...(dueAt ? { dueAt } : {}) }) },
  async answerCareRequest(id, status) { await api.patch(`/care-tasks/${id}`, { status }) },
  async cancelCareRequest(id) { await api.del(`/care-tasks/${id}`) },
  async invite({ relation, contact }) {
    const phone = toE164(contact.replace(/\s/g, ''))
    // "Người chăm sóc" means THEY look after ME; every other relation is me caring for them (the invitee still decides what to share).
    await api.postKeyed('/family/invitations', { phone, relationLabel: relation, direction: relation === 'Người chăm sóc' ? 'they_care_for_me' : 'i_care_for_them' })
  },
  async listInvitations() {
    const r = await api.get<{ sent: InvDto[]; received: InvDto[] }>('/family/invitations')
    const row = (d: InvDto, direction: 'sent' | 'received'): InvitationRow => ({ id: d.id, direction, relationLabel: d.relationLabel ?? '', counterpart: d.counterpartName ?? '', status: d.status, expiresLabel: day(d.expiresAt) })
    return [...r.received.map((d) => row(d, 'received')), ...r.sent.map((d) => row(d, 'sent'))]
  },
  async respondInvitation(id, accept) { await api.post(`/family/invitations/${id}/${accept ? 'accept' : 'decline'}`) },
  async cancelInvitation(id) { await api.del(`/family/invitations/${id}`) },
  async removeMember(m) { await api.del(`/family/members/${mid(m)}`) },

  async getPermissions(m): Promise<FamilyPermission> {
    const a = await api.get<{ scopes: Record<AccessScope, boolean> }>(`/family/members/${mid(m)}/permissions`)
    return { memberId: m, viewer: '', scopes: SCOPES.map((s) => ({ id: s.id, label: s.label, description: s.description, granted: a.scopes[s.id] === true })) }
  },
  /** The viewer cannot grant or revoke the relative's data: asking is the only legitimate move (the owner answers in 21a). */
  async setPermission(m, scope, granted) {
    if (!granted) throw new ApiError(403, 'NOT_OWNER', 'Chỉ người thân mới có thể thu hồi quyền họ đã chia sẻ.')
    await familyMore.requestAccess?.(m, scope)
  },
  async applyPreset() { throw new ApiError(403, 'NOT_OWNER', 'Mức chia sẻ do người thân quyết định.') },
  async requestAccess(m, scope) { await api.post(`/members/${mid(m)}/access-requests`, { scopes: [scope] }) },
  async listAccessRequests() {
    const r = await api.get<Page<ReqDto>>('/access-requests', { direction: 'outgoing', status: 'pending' })
    return r.items.flatMap((x) => x.scopes.map((scope) => ({ id: `${x.id}:${scope}`, memberId: memberIds.toUi(x.subjectId), scope, status: 'pending' as const, createdLabel: day(x.createdAt) })))
  },

  async listGrants(): Promise<GrantRow[]> {
    const r = await api.get<Page<GrantDto>>('/me/grants')
    return r.items.map((g) => ({ id: g.id, granteeType: g.granteeType === 'provider' ? 'provider' as const : 'user' as const, granteeUserId: g.granteeUserId ?? '', granteeName: g.granteeName ?? (g.granteeType === 'provider' ? 'Cơ sở y tế' : 'Người thân'), scopes: g.scopes.filter((s) => ALL.includes(s)), level: g.level, expiryLabel: g.expiresAt ? `Đến ${day(g.expiresAt)}` : 'Cho đến khi thu hồi' }))
  },
  async setGrant(userId, scopes) { await api.put(`/me/grants/users/${userId}`, { scopes, level: 'read' }) },
  async applyGrantPreset(userId, preset) { await api.post(`/me/grants/users/${userId}/preset`, { preset }) },
  async revokeGrant(id) { await api.del(`/me/grants/${id}`) },
  async listIncomingRequests(): Promise<IncomingAccessRequest[]> {
    const r = await api.get<Page<ReqDto>>('/access-requests', { direction: 'incoming', status: 'pending' })
    return r.items.map((x) => ({ id: x.id, requesterName: x.requesterName, scopes: x.scopes, message: x.message ?? '', createdLabel: day(x.createdAt) }))
  },
  async respondRequest(id, approve) { await api.post(`/access-requests/${id}/${approve ? 'approve' : 'decline'}`, approve ? {} : undefined) },
}
