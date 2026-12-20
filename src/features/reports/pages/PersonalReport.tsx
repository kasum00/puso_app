import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { AIInsightCard } from '@/components/health/HealthCards'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
const LIVE = apiMode === 'http'
import { USER } from '@/constants/seed'
import { fmtSleep } from '@/utils/format'

export default function PersonalReport() {
  const q = useSvc(['report', 'personal'], () => services.report.get('personal'))
  const l = useSvc(['latest', 'self'], () => services.health.getLatest('self'))
  return (
    <>
      <SubHeader title="Báo cáo cá nhân" back="/profile" right={<LinkButton to="/reports/share?scope=personal" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(r) => (
          <>
            <Card><h2 className="font-title text-title-md">{LIVE ? 'Báo cáo của bạn' : USER.fullName}</h2><p className="font-label text-label-md text-secondary-text">Kỳ báo cáo: {r.periodLabel}</p><p className="font-label text-label-sm text-primary-dark mt-1">{r.generatedFrom}</p></Card>
            {l.data && (!LIVE || l.data.have?.bp || l.data.have?.sleep) && (
              <div className="grid grid-cols-2 gap-3">
                <Card><p className="font-label text-label-md text-secondary-text">Huyết áp mới nhất</p><p className="font-title text-title-lg tabular-nums">{LIVE && !l.data.have?.bp ? '—' : `${l.data.sys}/${l.data.dia}`}</p><p className="font-label text-label-sm text-secondary-text">{l.data.bpSource === 'manual' ? 'Người dùng nhập' : 'mmHg • thiết bị'}</p></Card>
                <Card><p className="font-label text-label-md text-secondary-text">Giấc ngủ đêm qua</p><p className="font-title text-title-lg tabular-nums">{LIVE && !l.data.have?.sleep ? '—' : fmtSleep(l.data.sleepMin)}</p><p className="font-label text-label-sm text-secondary-text">Ngủ sâu: {fmtSleep(l.data.deepSleepMin)}</p></Card>
              </div>)}
            {r.sections.map((s) => <Card key={s.title}><h3 className="font-title text-title-md mb-1">{s.title}</h3><ul className="list-disc pl-5 font-body text-body-md text-secondary-text">{s.lines.map((x) => <li key={x}>{x}</li>)}</ul></Card>)}
          </>)}</QueryBoundary>
        <AIInsightCard title="Giải thích xu hướng bởi PUSO AI" body="Báo cáo tổng hợp dữ liệu theo dõi trong kỳ. Thông tin này chỉ mang tính tham khảo, không thay thế chẩn đoán của bác sĩ." />
      </main>
    </>
  )
}
