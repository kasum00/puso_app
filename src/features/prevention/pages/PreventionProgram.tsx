import { SubHeader } from '@/components/layout/AppHeader'
import { Card } from '@/components/ui/Card'
import { LinkButton } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { Icon } from '@/components/ui/Icon'
import { apiMode } from '@/services'
import { LivePrograms } from '../LivePrevention'

const phases = [['Tuần 1–2: Thiết lập đường nền', 'Đo huyết áp sáng – tối và đồng bộ nhịp tim khi ngủ để xác định ngưỡng an toàn cá nhân.'], ['Tuần 3–8: Ổn định thói quen', 'Duy trì vận động nhẹ nhàng, nhắc uống thuốc đúng giờ và cảnh báo sớm khi huyết áp dao động.'], ['Tuần 9–12: Đánh giá cùng bác sĩ', 'Tổng hợp báo cáo 90 ngày và tái khám chuyên khoa Tim mạch để điều chỉnh kế hoạch dài hạn.']]
function MockPreventionProgram() {
  const q = useSvc(['program'], () => services.risk.getPrograms())
  return (
    <>
      <SubHeader title="Phòng ngừa đột quỵ" back="/care" />
      <main className="px-page-margin flex flex-col gap-section">
        <Card tone="mint" className="flex flex-col gap-2"><div className="w-full h-24 rounded-lg bg-card-surface text-primary-deep-teal flex items-center justify-center"><Icon name="neurology" className="text-[3rem]" /></div><p className="font-label text-label-sm text-primary-dark">Chương trình 12 tuần • Đồng hành cùng bác sĩ</p><h2 className="font-title text-title-lg">Chủ động bảo vệ mạch máu não</h2><p className="font-body text-body-md text-secondary-text">Kết hợp theo dõi huyết áp, nhịp tim liên tục từ thiết bị đeo và đánh giá định kỳ cùng bác sĩ Tim mạch.</p></Card>
        <h2 className="font-title text-title-lg">Lộ trình 3 giai đoạn</h2>
        <ol className="flex flex-col gap-3">{phases.map(([t, b], i) => <li key={t} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3"><span className="w-8 h-8 rounded-full bg-primary-deep-teal text-white flex items-center justify-center font-title shrink-0">{i + 1}</span><div><h3 className="font-title text-title-md">{t}</h3><p className="font-body text-body-md text-secondary-text">{b}</p></div></li>)}</ol>
        <p className="font-label text-label-sm text-secondary-text">Chương trình hỗ trợ theo dõi và nhắc nhở; không thay thế điều trị hay chẩn đoán của bác sĩ.</p>
        <QueryBoundary q={q}>{({ program }) => program.enrolled ? <LinkButton to="/prevention/progress" full>Xem tiến độ chương trình</LinkButton> : <LinkButton to="/prevention/enroll" full>Tham gia chương trình</LinkButton>}</QueryBoundary>
      </main>
    </>
  )
}

export default function PreventionProgram() { return apiMode === 'http' ? <LivePrograms /> : <MockPreventionProgram /> }
