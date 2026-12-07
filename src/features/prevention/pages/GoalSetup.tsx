import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Section } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Controls'
import { useAct } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import { apiMode } from '@/services'
import { LiveGoalSetup } from '../LivePrevention'

const groups = [{ id: 'walk', icon: 'directions_walk', label: 'Vận động', unit: 'phút', vals: [20, 30, 45] }, { id: 'bp', icon: 'monitor_heart', label: 'Huyết áp', unit: 'ngày', vals: [3, 5, 7] }, { id: 'sleep', icon: 'bedtime', label: 'Giấc ngủ', unit: 'đêm', vals: [5, 6, 7] }, { id: 'water', icon: 'water_drop', label: 'Bù nước', unit: 'ml', vals: [1500, 1800, 2000] }]
function MockGoalSetup() {
  const nav = useNavigate(); const add = useAct(services.risk.addGoal, { success: 'Đã lưu mục tiêu' })
  const [gid, setGid] = useState('walk'); const [idx, setIdx] = useState(1); const [remind, setRemind] = useState(true)
  const g = groups.find((x) => x.id === gid) ?? groups[0]
  return (
    <>
      <SubHeader title="Thiết lập mục tiêu" back="/plan" />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Nhóm mục tiêu"><div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Nhóm mục tiêu">{groups.map((x) => <button key={x.id} type="button" role="radio" aria-checked={gid === x.id} onClick={() => { setGid(x.id); setIdx(1) }} className={cn('min-h-[64px] rounded-lg border flex items-center gap-2 px-4 font-title text-title-md', gid === x.id ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}><Icon name={x.icon} />{x.label}</button>)}</div></Section>
        <Section title={gid === 'walk' ? 'Thời lượng mỗi ngày' : 'Mức mục tiêu'}><div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Mức mục tiêu">{g.vals.map((v, i) => <button key={v} type="button" role="radio" aria-checked={idx === i} onClick={() => setIdx(i)} className={cn('min-h-[56px] rounded-lg border font-title text-title-md tabular-nums', idx === i ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle')}>{v} {g.unit}{i === 1 && <span className="block font-label text-label-sm opacity-80">Khuyến nghị</span>}</button>)}</div>
          <p className="font-label text-label-md text-secondary-text">Mức 30 phút/ngày phù hợp với nhịp tim nghỉ ngơi 64 bpm và mục tiêu phòng ngừa tim mạch của bạn. Đây là gợi ý tham khảo, không thay thế tư vấn của bác sĩ.</p></Section>
        <div className="bg-card-surface border border-border-subtle rounded-xl p-4 flex items-center justify-between gap-3"><div><p className="font-title text-title-md">Nhắc nhở nhẹ nhàng</p><p className="font-label text-label-md text-secondary-text">Gửi thông báo nếu chưa hoàn thành • 17:30 hằng ngày</p></div><Switch checked={remind} onChange={setRemind} label="Nhắc nhở nhẹ nhàng" /></div>
        <p className="font-label text-label-md flex justify-between px-1"><span className="text-secondary-text">Tần suất mục tiêu</span><span className="text-primary-dark">5 ngày / tuần</span></p>
        <Button full disabled={add.pending} onClick={async () => { if (await add.attempt({ label: `${g.label}: ${g.vals[idx]} ${g.unit}`, target: g.vals[idx], unit: g.unit, progress: 0 })) nav('/plan') }}>Lưu mục tiêu</Button>
      </main>
    </>
  )
}

export default function GoalSetup() { return apiMode === 'http' ? <LiveGoalSetup /> : <MockGoalSetup /> }
