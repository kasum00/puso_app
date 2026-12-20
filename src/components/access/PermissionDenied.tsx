import { useState } from 'react'
import { apiMode } from '@/services'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useSvc } from '@/hooks/useSvc'
import { usePermissionActions } from '@/hooks/useAccess'
import { services } from '@/services'
import { scopeLabel } from '@/services/access/policy'
import { useUi } from '@/stores/ui'
import type { AccessScope, MemberId } from '@/types/domain'

/**
 * Trạng thái "Không có quyền". Không hiển thị bất kỳ phần nào của dữ liệu bị hạn chế.
 * Hành động: gửi yêu cầu cấp quyền (người thân tự quyết định), hoặc quay về hồ sơ của mình.
 */
export function PermissionDenied({ memberId, scope, compact, showSwitchToSelf }: { memberId: MemberId; scope: AccessScope; compact?: boolean; showSwitchToSelf?: boolean }) {
  const members = useSvc(['members'], () => services.family.listMembers())
  const reqs = useSvc(['accessRequests'], () => services.family.listAccessRequests())
  const { request } = usePermissionActions(); const setActive = useUi((s) => s.setActiveMember); const [busy, setBusy] = useState(false)
  const who = members.data?.find((m) => m.id === memberId)?.relationLabel ?? 'Người thân'
  const pending = reqs.data?.some((r) => r.memberId === memberId && r.scope === scope)
  const label = scopeLabel(scope).toLowerCase()
  return (
    <section role="status" aria-label="Không có quyền truy cập" data-testid="permission-denied" className={compact ? 'bg-missing-surface text-on-missing-surface rounded-lg p-4 flex flex-col gap-3' : 'bg-missing-surface text-on-missing-surface rounded-xl p-5 flex flex-col gap-3'}>
      <div className="flex items-start gap-3"><Icon name="lock_person" className="text-[1.625rem] shrink-0" />
        <div className="flex flex-col gap-1 min-w-0"><h2 className="font-title text-title-md">Chưa được chia sẻ {label}</h2>
          <p className="font-body text-body-md text-pretty">{who} chưa cho phép bạn xem {label}. PUSO không hiển thị dữ liệu này cho bạn.</p></div></div>
      <div className="flex flex-col gap-2">
        {pending ? <p className="font-label text-label-md flex items-center gap-1.5"><Icon name="schedule" className="text-[1.125rem]" />Đã gửi yêu cầu — đang chờ {who} đồng ý</p>
          : <Button variant="outline" icon="send" disabled={busy} onClick={async () => { setBusy(true); await request(memberId, scope); setBusy(false) }}>Gửi yêu cầu cấp quyền</Button>}
        {showSwitchToSelf && <Button variant="ghost" onClick={() => setActive('self')}>Xem hồ sơ của tôi</Button>}
        {!compact && <Link to={`/family/${memberId}`} className="font-label text-label-lg underline min-h-[48px] inline-flex items-center">Về hồ sơ {who}</Link>}
      </div>
      <p className="font-label text-label-sm">{apiMode === 'http' ? 'Quyền này được máy chủ kiểm tra cho mỗi yêu cầu; giao diện chỉ hiển thị kết quả.' : 'Kiểm soát quyền trong bản demo chỉ mô phỏng ở giao diện; hệ thống thật kiểm tra quyền tại máy chủ.'}</p>
    </section>
  )
}
