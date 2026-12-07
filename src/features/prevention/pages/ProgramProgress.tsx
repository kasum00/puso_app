import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Card, Section } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { LinkButton } from '@/components/ui/Button'
import { QueryBoundary } from '@/components/ui/States'
import { StatusPill } from '@/components/ui/Status'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { apiMode } from '@/services'
import { LiveProgress } from '../LivePrevention'

function MockProgramProgress() {
  const q = useSvc(['program'], () => services.risk.getPrograms()); const tog = useAct(services.risk.toggleProgramAction)
  return (
    <>
      <SubHeader title="Tiến độ phòng ngừa" subtitle="Bố — Tuần 4/12" back="/prevention" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{({ program }) => !program.enrolled ? <Card className="flex flex-col gap-3"><p className="font-body text-body-md">Bố chưa tham gia chương trình.</p><LinkButton to="/prevention/enroll">Tham gia chương trình</LinkButton></Card> : (<>
          <Card tone="mint" className="flex flex-col gap-2"><p className="font-label text-label-sm text-primary-dark">Giai đoạn 2 • Ổn định thói quen</p><h2 className="font-title text-title-lg">Huyết áp đang cải thiện</h2>
            <div role="progressbar" aria-valuenow={33} aria-valuemin={0} aria-valuemax={100} aria-label="Tiến độ chương trình 33%" className="h-3 rounded-full bg-card-surface overflow-hidden"><div className="h-full bg-primary-deep-teal" style={{ width: '33%' }} /></div><p className="font-label text-label-md text-secondary-text tabular-nums">33% • Tuần 4/{program.totalWeeks}</p></Card>
          <div className="grid grid-cols-2 gap-3"><Card><p className="font-label text-label-sm text-secondary-text">Đầu chương trình</p><p className="font-title text-title-lg tabular-nums">138/86</p><StatusPill status="attention" label="Cần theo dõi" /></Card><Card><p className="font-label text-label-sm text-secondary-text">Tuần 4 hiện tại</p><p className="font-title text-title-lg tabular-nums">128/80</p><StatusPill status="stable" label="Giảm 10 mmHg" /></Card></div>
          <Section title="Lịch đo & theo dõi định kỳ"><ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
            <li className="p-4 flex gap-3 items-center"><Icon name="check_circle" filled className="text-primary-deep-teal" /><div className="flex-1"><p className="font-title text-title-md">Đo huyết áp sáng nay</p><p className="font-label text-label-md text-secondary-text">07:10 • 126/78 mmHg</p></div><span className="font-label text-label-sm text-on-stable-surface">Đã đo</span></li>
            <li className="p-4 flex gap-3 items-center"><Icon name="schedule" className="text-secondary-text" /><div className="flex-1"><p className="font-title text-title-md">Đo huyết áp buổi tối</p><p className="font-label text-label-md text-secondary-text">Nhắc lúc 20:00 hôm nay</p></div><span className="font-label text-label-sm text-secondary-text">Sắp tới</span></li>
            {program.actions.map((a) => <li key={a.id}><button type="button" role="checkbox" aria-checked={a.done} onClick={() => void tog.run(a.id)} className="w-full text-left p-4 flex gap-3 items-center min-h-[64px]"><Icon name={a.done ? 'check_circle' : 'radio_button_unchecked'} filled={a.done} className={a.done ? 'text-primary-deep-teal' : 'text-secondary-text'} /><span className="font-title text-title-md flex-1">{a.label}</span><span className="font-label text-label-sm text-secondary-text">{a.done ? 'Hoàn thành' : 'Chưa làm'}</span></button></li>)}</ul></Section>
          <Link to="/appointments" className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center gap-3 min-h-[72px]"><Icon name="event" className="text-primary-deep-teal" /><div className="flex-1"><p className="font-label text-label-sm text-secondary-text">Tái khám tuần 4 • Thứ 7, 05/12 • 09:30</p><p className="font-title text-title-md">BS. CKII Lê Hoàng Nam • Tim mạch</p></div><span className="font-label text-label-md text-primary-dark">Chi tiết</span></Link></>)}</QueryBoundary>
      </main>
    </>
  )
}

export default function ProgramProgress() { return apiMode === 'http' ? <LiveProgress /> : <MockProgramProgress /> }
