import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { Card } from '@/components/ui/Card'
import { Avatar } from '@/components/ui/Avatar'
import { StatusPill, statusText } from '@/components/ui/Status'
import type { Alert, FamilyMember, HealthStatus, MeasurementSource } from '@/types/domain'
import { cn, fmtSync } from '@/utils/format'

export const sourceLabel: Record<MeasurementSource, string> = { watch: 'PUSO Watch', cuff: 'Máy đo huyết áp', manual: 'Nhập tay', verified_record: 'Hồ sơ đã xác minh' }

export function VitalMetricCard({ icon, title, value, unit, note, status = 'stable', statusIcon, to }: { icon: string; title: string; value: string; unit?: string; note: string; status?: HealthStatus; statusIcon?: string; to?: string }) {
  const inner = (
    <>
      <header className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5 text-secondary-text"><Icon name={icon} className="text-[1.125rem]" /><h3 className="font-label text-label-md">{title}</h3></div>
        <Icon name={value === '—' ? 'info' : (statusIcon ?? (status === 'stable' ? 'check_circle' : 'info'))} filled className={cn('text-[1.125rem]', value === '—' ? 'text-secondary-text' : status === 'stable' ? 'text-stable' : 'text-needs-attention')} />
      </header>
      <div className="flex flex-wrap items-baseline gap-x-1 min-w-0"><span className="font-metric text-metric-md text-dark-ink tabular-nums">{value}</span>{unit && <span className="font-label text-label-sm text-secondary-text">{unit}</span>}</div>
      <p className={cn('font-label text-label-sm tabular-nums', status === 'stable' ? 'text-secondary-text' : statusText[status])}>{note}</p>
    </>
  )
  const cls = 'h-full bg-card-surface border border-border-subtle rounded-lg p-4 flex flex-col justify-between gap-2.5'
  return to ? <Link to={to} className={cn(cls, 'hover:border-primary-deep-teal transition-colors duration-state-change')}>{inner}</Link> : <article className={cls}>{inner}</article>
}

const DISCLAIMER = 'Gợi ý chỉ mang tính tham khảo, không thay thế bác sĩ.'
export function AIInsightCard({ title = 'Góc nhìn từ PUSO AI', body, advice, cta, children }: { title?: string; body: string; advice?: string; cta?: ReactNode; children?: ReactNode }) {
  return (
    <Card tone="ai" className="flex flex-col gap-3" aria-label={title}>
      <header className="flex items-center gap-2 text-primary-deep-teal"><Icon name="auto_awesome" filled className="text-[1.25rem]" /><h2 className="font-title text-title-md text-dark-ink">{title}</h2></header>
      <div className="flex flex-col gap-1.5">
        <p className="font-body text-body-md text-dark-ink text-pretty">{body}</p>
        {advice && <p className="font-label text-label-lg text-secondary-text text-pretty">{advice}</p>}
      </div>
      {children}
      {cta}
      <p className="font-label text-label-sm text-secondary-text">{DISCLAIMER}</p>
    </Card>
  )
}

export function FamilyMemberRow({ m, detail, to }: { m: FamilyMember; detail?: string; to: string }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 p-4 min-h-[72px] hover:bg-app-background transition-colors duration-state-change">
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={m.fullName} src={m.avatarUrl} size={44} />
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-title text-title-md text-dark-ink">{m.relationLabel === 'Của tôi' ? m.fullName : `${m.relationLabel} — ${m.fullName}`}</span>
          <span className="font-label text-label-sm text-secondary-text tabular-nums">{detail ?? `Đồng bộ ${fmtSync(m.lastSyncMin)}`}</span>
        </div>
      </div>
      <StatusPill status={m.status} label={m.statusLabel} />
    </Link>
  )
}

export function AlertCard({ a, who, to }: { a: Alert; who: string; to: string }) {
  const done = a.state === 'resolved'
  const tone = done ? 'bg-card-surface' : a.severity === 'urgent' ? 'bg-urgent-surface' : 'bg-card-surface'
  const pill = done ? <StatusPill status="stable" label="Theo dõi định kỳ" /> : a.severity === 'urgent' ? <StatusPill status="urgent" label="Cần xử lý ngay" /> : a.title.includes('kết nối') ? <StatusPill status="missing" label="Thiếu dữ liệu thiết bị" /> : <StatusPill status="attention" label="Nên kiểm tra lại" />
  return (
    <Link to={to} className={cn('border border-border-subtle rounded-xl p-4 flex flex-col gap-2 hover:border-primary-deep-teal transition-colors duration-state-change', tone, !a.read && 'border-l-4 border-l-needs-attention')}>
      <div className="flex items-center justify-between gap-2">{pill}<span className="font-label text-label-sm text-secondary-text tabular-nums">{a.timeLabel}</span></div>
      <h3 className="font-title text-title-md text-dark-ink">{a.title}</h3>
      <p className="font-label text-label-md text-primary-dark">{who}</p>
      <p className="font-body text-body-md text-secondary-text">{a.detail}</p>
      <span className={cn('font-label text-label-md inline-flex items-center gap-1', done ? 'text-on-stable-surface' : 'text-on-attention-surface')}>{a.state === 'new' ? 'Chưa xử lý' : a.state === 'acknowledged' ? 'Đã xác nhận' : a.state === 'followUp' ? 'Đang theo dõi' : 'Đã xử lý'}<Icon name="chevron_right" className="text-[1.125rem]" /></span>
    </Link>
  )
}

export function CareTaskRow({ icon, title, meta, done, onToggle }: { icon: string; title: string; meta?: string; done: boolean; onToggle: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2.5 min-h-[64px]">
      <div className="flex items-center gap-3 min-w-0"><Icon name={icon} className="text-primary-deep-teal text-[1.375rem]" />
        <div className="flex flex-col min-w-0"><span className={cn('font-body text-body-md text-dark-ink', done && 'line-through text-secondary-text')}>{title}</span>{meta && <span className="font-label text-label-sm text-secondary-text">{meta}</span>}</div></div>
      <button type="button" onClick={onToggle} aria-pressed={done} aria-label={`${done ? 'Bỏ đánh dấu' : 'Đánh dấu hoàn thành'}: ${title}`}
        className={cn('inline-flex items-center justify-center min-h-[48px] min-w-[48px] -mr-2 rounded-full cursor-pointer', done ? 'text-stable' : 'text-secondary-text hover:text-primary-deep-teal')}>
        <Icon name={done ? 'check_circle' : 'radio_button_unchecked'} filled={done} className="text-[1.625rem]" />
      </button>
    </li>
  )
}
