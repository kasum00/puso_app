import type { HealthStatus } from '@/types/domain'
import { cn } from '@/utils/format'
import { Icon } from './Icon'

const map: Record<HealthStatus, { cls: string; icon: string }> = {
  stable: { cls: 'bg-stable-surface text-on-stable-surface', icon: 'check_circle' },
  attention: { cls: 'bg-attention-surface text-on-attention-surface', icon: 'info' },
  urgent: { cls: 'bg-urgent-surface text-on-urgent-surface', icon: 'error' },
  missing: { cls: 'bg-missing-surface text-on-missing-surface', icon: 'watch_off' },
  restricted: { cls: 'bg-missing-surface text-on-missing-surface', icon: 'lock' },
}
/** Không chỉ dùng màu: luôn có icon + nhãn tiếng Việt. */
export function StatusPill({ status, label, className }: { status: HealthStatus; label: string; className?: string }) {
  const m = map[status]
  return (
    <span role="status" data-status={status} className={cn('inline-flex items-center gap-1 px-2.5 py-1 rounded-full shrink-0', m.cls, className)}>
      <Icon name={m.icon} filled className="text-[1rem]" /><span className="font-label text-label-sm">{label}</span>
    </span>
  )
}
export const statusText: Record<HealthStatus, string> = { stable: 'text-on-stable-surface', attention: 'text-on-attention-surface', urgent: 'text-on-urgent-surface', missing: 'text-on-missing-surface', restricted: 'text-on-missing-surface' }
