import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/Controls'
import { Section } from '@/components/ui/Card'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'

const recipients = [['BS. CKII Lê Hoàng Nam', 'Bác sĩ điều trị • Tim mạch', 'stethoscope'], ['Mẹ — Trần Thị Lan', 'Người thân trong gia đình', 'group']] as const
export default function ReportSharing() {
  const [sp] = useSearchParams(); const [scope, setScope] = useState<'personal' | 'family'>(sp.get('scope') === 'family' ? 'family' : 'personal')
  const [range, setRange] = useState('30'); const [to, setTo] = useState<string>(recipients[0][0]); const [done, setDone] = useState(false)
  const share = useAct(services.report.share, { success: 'Đã tạo liên kết chia sẻ (mô phỏng)' }); const list = useSvc(['shares'], () => services.report.shares())
  const report = useSvc(['report', scope], () => services.report.get(scope))
  return (
    <>
      <SubHeader title="Chia sẻ báo cáo" back={scope === 'family' ? '/reports/family' : '/reports/personal'} />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Loại báo cáo"><SegmentedControl label="Loại báo cáo" value={scope} onChange={(v) => { setScope(v); setDone(false) }} options={[{ id: 'personal', label: 'Cá nhân' }, { id: 'family', label: 'Gia đình' }]} /></Section>
        <Section title="Khoảng thời gian tổng hợp"><SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} options={[{ id: '7', label: '7 ngày' }, { id: '30', label: '30 ngày' }, { id: '90', label: '90 ngày' }]} /></Section>
        <Section title="Người nhận báo cáo"><div role="radiogroup" aria-label="Người nhận" className="flex flex-col gap-2">{recipients.map(([n, s, i]) => <button key={n} type="button" role="radio" aria-checked={to === n} onClick={() => setTo(n)} className={cn('min-h-[64px] rounded-lg border p-4 flex items-center gap-3 text-left', to === n ? 'bg-soft-mint border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}><Icon name={i} className="text-primary-deep-teal" /><div className="flex-1 min-w-0"><p className="font-title text-title-md">{n}</p><p className="font-label text-label-md text-secondary-text">{s}</p></div>{to === n && <Icon name="check_circle" filled className="text-primary-deep-teal" />}</button>)}</div></Section>
        <Section title="Nội dung sẽ được chia sẻ">
          <QueryBoundary q={report} skeleton={<div className="skeleton h-24" />}>{(r) => (
            <ul className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2 font-label text-label-md">
              {r.sections.filter((s) => s.lines.length && s.title !== 'Lưu ý').map((s) => <li key={s.title} className="flex gap-2"><Icon name="check_circle" className="text-primary-deep-teal text-[1.25rem] shrink-0" />{s.title}</li>)}
              {r.sections.filter((s) => s.excluded?.length).map((s) => <li key={`${s.title}-x`} className="flex gap-2 text-on-missing-surface"><Icon name="lock" className="text-[1.25rem] shrink-0" />{s.title}: chỉ phần được chia sẻ</li>)}
            </ul>)}</QueryBoundary>
        </Section>
        <div className="bg-soft-mint rounded-lg p-3 flex gap-2"><Icon name="link" className="text-primary-deep-teal" /><p className="font-label text-label-md">Liên kết 48 giờ, tự động hết hạn. Bản demo chỉ tạo bản ghi mô phỏng — không gửi dữ liệu đi đâu.</p></div>
        <Button full icon="share" disabled={share.pending} onClick={async () => { if (await share.attempt(scope, to, 2)) setDone(true) }}>Tạo liên kết chia sẻ (mô phỏng)</Button>
        {done && <p role="status" className="font-label text-label-md text-on-stable-surface">Đã tạo liên kết mô phỏng cho {to}. Liên kết sẽ hết hạn sau 48 giờ.</p>}
        <QueryBoundary q={list}>{(s) => s.length ? <Section title="Liên kết đã tạo"><ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{s.map((x) => <li key={x.id} className="p-4 flex justify-between gap-2"><span className="font-title text-title-md min-w-0">{x.recipient}</span><span className="font-label text-label-md text-secondary-text shrink-0">{x.scope} • {x.expiry}</span></li>)}</ul></Section> : null}</QueryBoundary>
      </main>
    </>
  )
}
