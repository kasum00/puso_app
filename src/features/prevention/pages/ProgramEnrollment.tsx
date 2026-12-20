import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Checkbox } from '@/components/ui/Controls'
import { Avatar } from '@/components/ui/Avatar'
import { useAct, useSvc } from '@/hooks/useSvc'
import { USER } from '@/constants/seed'
import { services } from '@/services'
import { apiMode } from '@/services'
import { LiveEnroll } from '../LivePrevention'

function MockProgramEnrollment() {
  const nav = useNavigate(); const enroll = useAct(services.risk.enroll, { success: 'Đã đăng ký chương trình phòng ngừa' })
  const [a, setA] = useState(false); const [b, setB] = useState(false); const [tried, setTried] = useState(false)
  const members = useSvc(['members'], () => services.family.listMembers()); const hasFather = !!members.data?.some((m) => m.id === 'father')
  const submit = async () => { setTried(true); if (!a) return; if (await enroll.attempt()) nav('/prevention/progress') }
  return (
    <>
      <SubHeader title="Đăng ký chương trình" back="/prevention" />
      <main className="px-page-margin flex flex-col gap-section">
        {hasFather ? (
        <Section title="Thành viên tham gia"><Card className="flex flex-col gap-3"><div className="flex items-center gap-3"><Avatar name="Bố" /><div><h2 className="font-title text-title-md">Bố — Nguyễn Văn Minh</h2><p className="font-label text-label-md text-secondary-text">68 tuổi • Đã kết nối PUSO Watch</p></div></div>
          <dl className="grid grid-cols-2 gap-3"><div><dt className="font-label text-label-sm text-secondary-text">Huyết áp gần nhất</dt><dd className="font-title text-title-md tabular-nums">138/86 mmHg</dd></div><div><dt className="font-label text-label-sm text-secondary-text">Bác sĩ phụ trách</dt><dd className="font-title text-title-md">BS. Lê Hoàng Nam</dd></div></dl></Card></Section>
        ) : (
          <Section title="Thành viên tham gia"><Card className="flex items-center gap-3"><Avatar name={USER.fullName} /><div><h2 className="font-title text-title-md">Tôi — {USER.fullName}</h2><p className="font-label text-label-md text-secondary-text">Chưa có số đo gần đây</p></div></Card></Section>
        )}
        <Section title="Xác nhận & Đồng thuận"><div className="bg-card-surface border border-border-subtle rounded-xl px-4">
          <Checkbox checked={a} onChange={setA} error={tried && !a ? 'Cần đồng ý chia sẻ dữ liệu để tham gia chương trình.' : undefined} label="Đồng ý chia sẻ dữ liệu huyết áp, nhịp tim và giấc ngủ trong 12 tuần cho bác sĩ Tim mạch phụ trách." />
          <Checkbox checked={b} onChange={setB} label={hasFather ? `Cho phép tôi (${USER.fullName}) nhận nhắc nhở đo chỉ số và xem báo cáo tiến độ của bố. (không bắt buộc)` : 'Cho phép PUSO nhắc tôi đo chỉ số và xem báo cáo tiến độ. (không bắt buộc)'} /></div></Section>
        <Button full disabled={enroll.pending} onClick={() => void submit()}>Hoàn tất đăng ký</Button>
      </main>
    </>
  )
}

export default function ProgramEnrollment() { return apiMode === 'http' ? <LiveEnroll /> : <MockProgramEnrollment /> }
