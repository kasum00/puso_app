import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { SkeletonList } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { VIEWER_ID } from '@/services/access/policy'
import type { ScreenDef } from '@/app/router/screens'
import { PermissionDenied } from './PermissionDenied'

/**
 * ROUTE LEVEL: chặn truy cập trực tiếp bằng URL vào màn hình chứa dữ liệu của người thân khi không có quyền.
 * Chủ sở hữu dữ liệu được xác định qua `access.resolveOwner` (không tải nội dung). Tài nguyên không tồn tại → để trang
 * tự hiển thị "không tìm thấy".
 */
export function ScreenGate({ screen, children }: { screen: ScreenDef; children: ReactNode }) {
  const rule = screen.access!
  const params = useParams(); const active = useUi((s) => s.activeMemberId)
  const resourceId = rule.owner === 'active' ? '' : params[rule.param ?? ''] ?? ''
  const owner = useSvc(['owner', rule.owner, resourceId, active], async () => (rule.owner === 'active' ? active : services.access.resolveOwner(rule.owner as 'alert' | 'record' | 'appointment', resourceId)))
  const memberId = owner.data ?? VIEWER_ID
  const acc = useSvc(['access', memberId], () => services.access.getAccess(memberId))
  if (owner.isLoading || acc.isLoading) return <div className="p-page-margin"><SkeletonList /></div>
  if (owner.data && owner.data !== VIEWER_ID && acc.data && !acc.data.scopes[rule.scope]) {
    return (
      <>
        <SubHeader title={screen.name} back={rule.owner === 'active' ? undefined : rule.back} />
        <main className="px-page-margin flex flex-col gap-section"><PermissionDenied memberId={owner.data} scope={rule.scope} showSwitchToSelf={rule.owner === 'active'} /></main>
      </>
    )
  }
  return <>{children}</>
}
