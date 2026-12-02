import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { AIInsightCard } from '@/components/health/HealthCards'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

export default function PersonalReport() {
  const q = useSvc(['report', 'personal'], () => services.report.get('personal'))
  return (
    <>
      <SubHeader title="Báo cáo cá nhân" back="/profile" right={<LinkButton to="/reports/share" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <Card><h2 className="font-title text-title-md">Nguyễn Minh Anh (36 tuổi)</h2><p className="font-label text-label-md text-secondary-text">Kỳ báo cáo: 03/11 – 02/12/2026 (30 ngày)</p><p className="font-label text-label-sm text-primary-dark mt-1">Dữ liệu đo từ PUSO Watch • 60 lần đo</p></Card>
        <div className="grid grid-cols-2 gap-3"><Card><p className="font-label text-label-md text-secondary-text">Huyết áp TB</p><p className="font-title text-title-lg tabular-nums">119/76</p><p className="font-label text-label-sm text-on-stable-surface">Trong ngưỡng tham khảo</p></Card><Card><p className="font-label text-label-md text-secondary-text">Giấc ngủ TB</p><p className="font-title text-title-lg tabular-nums">7g 18p</p><p className="font-label text-label-sm text-secondary-text">Ngủ sâu TB: 1g 32p</p></Card></div>
        <QueryBoundary q={q}>{(r) => <>{r.sections.map((s) => <Card key={s.title}><h3 className="font-title text-title-md mb-1">{s.title}</h3><ul className="list-disc pl-5 font-body text-body-md text-secondary-text">{s.lines.map((l) => <li key={l}>{l}</li>)}</ul></Card>)}</>}</QueryBoundary>
        <AIInsightCard title="Giải thích xu hướng bởi PUSO AI" body="Các chỉ số đo 30 ngày qua cho thấy nhịp sinh hoạt ổn định. Thông tin này chỉ mang tính tham khảo, không thay thế chẩn đoán của bác sĩ." />
      </main>
    </>
  )
}
