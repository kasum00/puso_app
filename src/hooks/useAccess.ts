import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useChat } from '@/stores/chat'
import { useUi } from '@/stores/ui'
import { VIEWER_ID } from '@/services/access/policy'
import type { AccessScope, MemberId } from '@/types/domain'

/**
 * Quyết định truy cập ở COMPONENT LEVEL. Nguồn: `services.access.getAccess` (service level dùng cùng policy).
 * Trong lúc đang tải, `can()` trả false (mặc định từ chối) để không lóe dữ liệu trước khi biết quyền.
 */
export function useAccess(memberId: MemberId) {
  const q = useSvc(['access', memberId], () => services.access.getAccess(memberId))
  const self = memberId === VIEWER_ID
  return { can: (s: AccessScope) => self || q.data?.scopes[s] === true, loading: !self && q.isLoading, error: q.error, scopes: q.data?.scopes }
}

/**
 * Gọi sau MỌI thay đổi quyền. Xóa dữ liệu sức khỏe đã cache (của mọi thành viên, kể cả danh sách tổng hợp như cảnh báo,
 * thông báo, báo cáo) để không còn hiển thị dữ liệu cũ sau khi bị thu hồi; truy vấn đang hiển thị được reset và tải lại
 * qua service (đã áp quyền mới). Lịch sử trò chuyện AI có thể chứa dữ liệu người thân nên cũng bị xóa.
 */
export function onPermissionChanged(qc: QueryClient) {
  const keep = (k: readonly unknown[]) => k[0] === 'perm' || k[0] === 'accessRequests'
  qc.removeQueries({ type: 'inactive', predicate: (q) => !keep(q.queryKey) })
  void qc.resetQueries({ type: 'active', predicate: (q) => !keep(q.queryKey) })
  void qc.invalidateQueries({ predicate: (q) => keep(q.queryKey) })
  useChat.getState().clear()
}

/** Thao tác thay đổi quyền + yêu cầu quyền, có toast và dọn cache. */
export function usePermissionActions() {
  const qc = useQueryClient(); const toast = useUi((s) => s.showToast)
  const run = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); onPermissionChanged(qc); toast(ok) } catch (e) { toast(e instanceof Error ? e.message : 'Không thể cập nhật quyền', 'error') }
  }
  return {
    setScope: (m: MemberId, s: AccessScope, granted: boolean) => run(() => services.family.setPermission(m, s, granted), granted ? 'Đã bật quyền chia sẻ' : 'Đã tắt quyền chia sẻ — dữ liệu liên quan đã bị ẩn'),
    applyPreset: (m: MemberId, presetId: string) => run(() => services.family.applyPreset(m, presetId), 'Đã áp dụng mức quyền'),
    request: async (m: MemberId, s: AccessScope) => {
      try { await services.family.requestAccess(m, s); void qc.invalidateQueries({ queryKey: ['accessRequests'] }); void qc.invalidateQueries({ queryKey: ['notifications'] }); toast('Đã gửi yêu cầu cấp quyền (mô phỏng)') }
      catch (e) { toast(e instanceof Error ? e.message : 'Không thể gửi yêu cầu', 'error') }
    },
  }
}

/** Danh sách thành viên mà người xem có quyền `scope` — dùng cho các form chọn "áp dụng cho ai". */
export function useMemberOptions(scope: AccessScope) {
  const members = useSvc(['members'], () => services.family.listMembers())
  const access = useSvc(['access', 'all'], async () => Promise.all((members.data ?? []).map((m) => services.access.getAccess(m.id))), { enabled: !!members.data })
  const allowed = new Set((access.data ?? []).filter((a) => a.memberId === VIEWER_ID || a.scopes[scope]).map((a) => a.memberId))
  allowed.add(VIEWER_ID)
  return (members.data ?? []).filter((m) => allowed.has(m.id)).map((m) => ({ id: m.id, label: m.id === VIEWER_ID ? 'Tôi' : m.relationLabel }))
}
