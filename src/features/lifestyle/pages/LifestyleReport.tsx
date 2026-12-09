/** L7 — Báo cáo lối sống (Phase 37). Số liệu người dùng tự khai trong kỳ, có nhãn nguồn; thiếu ≠ 0; không điểm/ngưỡng/khuyến nghị. `?member=` xem của người thân (theo phạm vi họ chia sẻ). */
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Select } from '@/components/ui/Controls'
import { NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { LifestyleReportGoal, LifestyleReportPillar, MemberId } from '@/types/domain'
import { progressText } from '../GoalsSection'
import { PILLARS, figureLines, measureOf } from '../shared'

function GoalsLine({ g, own }: { g: LifestyleReportGoal; own: boolean }) {
  const m = measureOf(g.pillar, g.measure)
  return (
    <li className="py-2 flex flex-col gap-0.5" data-testid="report-goal">
      <p className="font-body text-body-md text-dark-ink">{m?.label ?? g.measure} — {g.direction === 'at_most' ? 'nhiều nhất' : 'ít nhất'} {g.target.toLocaleString('vi-VN')}{m?.unit ? ` ${m.unit}` : ''} {g.period === 'day' ? 'mỗi ngày' : 'mỗi tuần'}</p>
      <p className="font-label text-label-md text-secondary-text">Tiến độ tính từ ghi nhận: {progressText(g, m?.unit ?? '', own ? 'bạn' : 'người này')}</p>
      {g.confirmedByUser && <p className="font-label text-label-md text-secondary-text">Mục tiêu này do chính người đặt tự đánh dấu đã đạt.</p>}
    </li>
  )
}

const SOURCE = { self_report: 'Tự khai', device: 'Thiết bị' }

function PillarBlock({ p }: { p: LifestyleReportPillar }) {
  const meta = PILLARS.find((x) => x.id === p.pillar)
  const lines = p.status === 'available' ? figureLines(p.pillar, p.figures) : []
  return (
    <Card className="flex flex-col gap-1" data-testid={`report-pillar-${p.pillar}`}>
      <h3 className="font-title text-title-md text-dark-ink">{meta?.label ?? p.pillar}</h3>
      {p.status === 'no_data' ? <p className="font-body text-body-md text-secondary-text">Chưa có ghi nhận trong kỳ này.</p> : (
        <>
          <p className="font-label text-label-md text-secondary-text">{p.daysWithData}/{p.daysInPeriod} ngày có ghi nhận{p.sources.length ? ` • ${p.sources.map((s) => SOURCE[s]).join(', ')}` : ''}</p>
          {lines.length > 0 && <ul className="list-disc pl-5 font-body text-body-md text-secondary-text">{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
        </>)}
    </Card>
  )
}

export default function LifestyleReport() {
  const [sp] = useSearchParams()
  const member = (sp.get('member') ?? 'self') as MemberId
  const own = member === 'self'
  const [days, setDays] = useState(30)
  const [link, setLink] = useState<string | undefined>()
  const q = useSvc(['lifestyle', 'report', member, days], () => services.report.lifestyle(member, days))
  const share = useAct(services.report.shareLifestyle)
  return (
    <>
      <SubHeader title="Báo cáo lối sống" back={own ? '/lifestyle' : '/family'} />
      <main className="px-page-margin flex flex-col gap-section">
        <NoticeBanner tone="missing" icon="edit_note" title="Số liệu do chính người ghi nhập" body="Báo cáo chỉ cộng lại những gì được tự khai trong kỳ. Không có điểm số, mức khuyến nghị hay nhận định tốt/xấu; ngày chưa ghi không được tính là 0." />
        <Select label="Kỳ báo cáo" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}><option value="7">7 ngày gần nhất</option><option value="14">14 ngày gần nhất</option><option value="30">30 ngày gần nhất</option></Select>
        <QueryBoundary q={q}>{(r) => (
          <>
            <p className="font-label text-label-md text-secondary-text" data-testid="report-period">Kỳ báo cáo {r.period.from} → {r.period.to}</p>
            {r.groups.length === 0 && <NoticeBanner tone="missing" icon="lock" title="Chưa được chia sẻ" body="Người này chưa chia sẻ dữ liệu lối sống với bạn." />}
            {r.groups.map((g) => (
              <Section key={g.group} title={g.group === 'lifestyle' ? 'Dinh dưỡng, vận động, giấc ngủ' : 'Căng thẳng, chất có hại, kết nối xã hội (riêng tư)'}>
                <div className="flex flex-col gap-3">
                  {g.pillars.map((p) => <PillarBlock key={p.pillar} p={p} />)}
                  {g.goals.length > 0 && <Card><h3 className="font-title text-title-md mb-1">{own ? 'Mục tiêu do bạn đặt' : 'Mục tiêu do người này đặt'}</h3><ul className="divide-y divide-border-subtle">{g.goals.map((x: LifestyleReportGoal) => <GoalsLine key={`${x.pillar}-${x.measure}-${x.period}-${x.direction}`} g={x} own={own} />)}</ul></Card>}
                </div>
              </Section>))}
            {r.excluded.length > 0 && r.groups.length > 0 && <NoticeBanner tone="missing" icon="lock" title="Một phần chưa được chia sẻ" body="Có nhóm dữ liệu lối sống không nằm trong báo cáo vì chưa được chia sẻ với bạn." />}
          </>)}</QueryBoundary>
        {own && (
          <Section title="Chia sẻ">
            <Card className="flex flex-col gap-3">
              <p className="font-body text-body-md text-secondary-text text-pretty">Liên kết chỉ gồm dinh dưỡng, vận động và giấc ngủ (30 ngày). Căng thẳng, chất có hại và kết nối xã hội không bao giờ có trong liên kết. Liên kết ngừng hiển thị nếu bạn rút đồng ý ghi nhận lối sống.</p>
              <Button variant="outline" full disabled={share.pending} onClick={async () => { const r = await share.run(7); setLink(r?.url) }}>Tạo liên kết 7 ngày</Button>
              {link && <p className="font-label text-label-md break-all select-all" data-testid="report-link">{link}</p>}
            </Card>
          </Section>)}
      </main>
    </>
  )
}
