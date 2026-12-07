import { SubHeader } from '@/components/layout/AppHeader'
import { AIInsightCard } from '@/components/health/HealthCards'
import { Card } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/format'
import { apiMode } from '@/services'
import { LiveWeekly } from '../LivePrevention'

const days = [['T2', true], ['T3', true], ['T4', false], ['T5', true], ['T6', true], ['T7', true], ['CN', false]] as const
function MockWeeklyProgress() {
  return (
    <>
      <SubHeader title="Tiến độ tuần" subtitle="26/11 – 02/12" back="/plan" />
      <main className="px-page-margin flex flex-col gap-section">
        <Card className="flex flex-col gap-3"><div className="flex justify-between items-center"><h2 className="font-title text-title-md">Đi bộ 30 phút/ngày</h2><span className="px-2.5 py-1 rounded-full bg-stable-surface text-on-stable-surface font-label text-label-sm">Đều đặn</span></div>
          <p className="font-title text-title-lg tabular-nums">5 / 7 ngày</p>
          <ul className="grid grid-cols-7 gap-1" aria-label="Các ngày trong tuần">{days.map(([d, ok]) => <li key={d} className="flex flex-col items-center gap-1"><span className={cn('w-10 h-10 rounded-full flex items-center justify-center', ok ? 'bg-primary-deep-teal text-white' : 'bg-missing-surface text-secondary-text')}><Icon name={ok ? 'check' : 'remove'} className="text-[1.25rem]" /></span><span className="font-label text-label-sm">{d}</span><span className="sr-only">{ok ? 'Đạt mục tiêu' : 'Chưa đạt mục tiêu'}</span></li>)}</ul></Card>
        <h2 className="font-title text-title-lg">Tín hiệu tích cực tuần qua</h2>
        <div className="grid grid-cols-2 gap-3"><Card><p className="font-label text-label-md text-secondary-text">Huyết áp TB</p><p className="font-title text-title-lg tabular-nums">119/76</p><p className="font-label text-label-sm text-on-stable-surface">Giảm 3 mmHg</p></Card><Card><p className="font-label text-label-md text-secondary-text">Giấc ngủ TB</p><p className="font-title text-title-lg tabular-nums">7g 18p</p><p className="font-label text-label-sm text-on-stable-surface">Ổn định</p></Card></div>
        <AIInsightCard title="Nhịp vận động rất bền vững" body="Những ngày bạn đi bộ đủ 30 phút, huyết áp buổi tối giữ ổn định hơn và thời gian vào giấc ngủ sâu cũng tốt hơn. Đây là mối liên hệ quan sát được, không phải kết luận y khoa." />
      </main>
    </>
  )
}

export default function WeeklyProgress() { return apiMode === 'http' ? <LiveWeekly /> : <MockWeeklyProgress /> }
