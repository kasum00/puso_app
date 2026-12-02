import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/utils/format'
import { Button } from './Button'
import { Icon } from './Icon'
import { PermissionDenied } from '@/components/access/PermissionDenied'
import { isAccessDenied } from '@/services/access/policy'

export function LoadingState({ label = 'Đang đồng bộ dữ liệu…' }: { label?: string }) {
  return <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-8 text-secondary-text"><Icon name="sync" className="text-[20px] animate-spin" /><span className="font-label text-label-lg">{label}</span></div>
}
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return <div role="status" aria-label="Đang tải" className="flex flex-col gap-3">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-[72px] w-full" />)}</div>
}
export function EmptyState({ icon = 'inbox', title, body, action }: { icon?: string; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="bg-missing-surface text-on-missing-surface rounded-xl p-6 flex flex-col items-center text-center gap-2">
      <Icon name={icon} className="text-[32px]" /><h3 className="font-title text-title-md">{title}</h3>
      <p className="font-body text-body-md">{body}</p>{action}
    </div>
  )
}
export function ErrorState({ message = 'Không thể tải dữ liệu.', onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="bg-urgent-surface text-on-urgent-surface rounded-xl p-5 flex flex-col gap-3">
      <div className="flex items-start gap-2"><Icon name="error" filled className="text-[22px]" /><p className="font-body text-body-md">{message}</p></div>
      {onRetry && <Button variant="outline" onClick={onRetry} icon="refresh">Thử lại</Button>}
    </div>
  )
}
export function OfflineBanner({ lastSync = '5 phút trước' }: { lastSync?: string }) {
  return <div role="status" className="bg-missing-surface border border-border-subtle rounded-md px-4 py-3 flex items-center gap-2 text-on-missing-surface"><Icon name="cloud_off" className="text-[20px]" /><p className="font-label text-label-md">Bạn đang ngoại tuyến. Hiển thị dữ liệu đã lưu, cập nhật {lastSync}.</p></div>
}
/** Banner theo demo state: mất kết nối, pin yếu, cảm biến kém, dữ liệu cũ… */
export function NoticeBanner({ tone, icon, title, body, to, cta }: { tone: 'attention' | 'missing' | 'urgent'; icon: string; title: string; body: string; to?: string; cta?: string }) {
  const c = { attention: 'bg-attention-surface text-on-attention-surface', missing: 'bg-missing-surface text-on-missing-surface', urgent: 'bg-urgent-surface text-on-urgent-surface' }[tone]
  return (
    <div role="status" className={cn('rounded-lg p-4 flex items-start gap-3', c)}>
      <Icon name={icon} filled className="text-[22px] mt-0.5" />
      <div className="flex flex-col gap-1"><p className="font-title text-title-md">{title}</p><p className="font-body text-body-md">{body}</p>
        {to && <Link to={to} className="font-label text-label-lg underline min-h-[48px] inline-flex items-center">{cta}</Link>}</div>
    </div>
  )
}
export function QueryBoundary<T>({ q, children, skeleton }: { q: { data: T | undefined; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: (d: T) => ReactNode; skeleton?: ReactNode }) {
  if (q.isLoading) return <>{skeleton ?? <SkeletonList />}</>
  // Không có quyền: hiển thị trạng thái riêng, KHÔNG hiển thị nút "Thử lại" như lỗi mạng.
  if (q.isError && isAccessDenied(q.error)) return <PermissionDenied memberId={q.error.memberId} scope={q.error.scope} compact />
  if (q.isError || q.data === undefined) return <ErrorState message={q.error instanceof Error ? q.error.message : undefined} onRetry={() => void q.refetch()} />
  return <>{children(q.data)}</>
}
