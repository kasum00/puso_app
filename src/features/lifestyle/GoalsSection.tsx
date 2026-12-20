/** Phase 36 — Mục tiêu của một trụ cột. Người dùng tự chọn đại lượng và mức; PUSO không đề xuất, không chấm điểm. Tiến độ chỉ tính từ những gì đã ghi (chưa ghi ≠ 0 ≠ chưa đạt). */
import { useState } from 'react'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Controls'
import { NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { LifestyleGoalInfo } from '@/types/domain'
import { GOAL_MEASURES, measureOf, type LogPillar } from './shared'

const num = (n: number) => n.toLocaleString('vi-VN')
const per = (p: 'day' | 'week') => (p === 'day' ? 'mỗi ngày' : 'mỗi tuần')

export function progressText(g: Pick<LifestyleGoalInfo, 'period' | 'target' | 'status' | 'progress'>, unit: string, who = 'bạn'): string {
  const u = unit ? ` ${unit}` : ''
  const v = g.progress.value
  switch (g.progress.state) {
    case 'no_data': return g.period === 'day' ? `Hôm nay ${who} chưa ghi nhận gì cho mục này.` : `Tuần này ${who} chưa ghi nhận gì cho mục này.`
    case 'in_progress': return `Đang theo dõi: ${num(v ?? 0)}/${num(g.target)}${u}`
    case 'met': return `Đã bằng hoặc vượt mức ${who} đặt: ${num(v ?? 0)}/${num(g.target)}${u}`
    case 'within_limit': return `Đang trong giới hạn ${who} đặt: ${num(v ?? 0)}/${num(g.target)}${u}`
    case 'over_limit': return `Đã vượt giới hạn ${who} đặt: ${num(v ?? 0)}/${num(g.target)}${u}`
    default: return g.status === 'achieved' ? `${who === 'bạn' ? 'Bạn' : 'Người này'} đã đánh dấu đã đạt. PUSO không tính tiếp.` : 'Đã lưu trữ. PUSO không tính tiếp.'
  }
}

function GoalRow({ g, busy, onStatus }: { g: LifestyleGoalInfo; busy: boolean; onStatus: (s: 'active' | 'achieved' | 'archived') => void }) {
  const m = measureOf(g.pillar, g.measure)
  const unit = m?.unit ?? ''
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="lifestyle-goal">
      <p className="font-body text-body-lg text-dark-ink text-pretty">{m?.label ?? g.measure} — {g.direction === 'at_most' ? 'nhiều nhất' : 'ít nhất'} {num(g.target)}{unit ? ` ${unit}` : ''} {per(g.period)}</p>
      <p className="font-label text-label-md text-secondary-text" data-testid="goal-progress">{progressText(g, unit)}</p>
      {g.status === 'active' && g.progress.fraction !== null && <div role="progressbar" aria-label="Tiến độ so với mức bạn đặt" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g.progress.fraction * 100)} className="h-2 rounded-full bg-border-subtle overflow-hidden"><div className="h-full bg-primary-deep-teal" style={{ width: `${g.progress.fraction * 100}%` }} /></div>}
      <div className="flex flex-wrap gap-2">
        {g.status === 'active' && <><Button variant="outline" disabled={busy} onClick={() => onStatus('achieved')}>Tôi đánh dấu đã đạt</Button><Button variant="ghost" disabled={busy} onClick={() => onStatus('archived')} aria-label={`Lưu trữ mục tiêu: ${m?.label ?? g.measure}`}>Lưu trữ</Button></>}
        {g.status === 'achieved' && <><Button variant="outline" disabled={busy} onClick={() => onStatus('active')}>Theo dõi lại</Button><Button variant="ghost" disabled={busy} onClick={() => onStatus('archived')}>Lưu trữ</Button></>}
      </div>
    </li>
  )
}

function AddGoal({ pillar }: { pillar: LogPillar }) {
  const measures = GOAL_MEASURES[pillar]
  const [measure, setMeasure] = useState(measures[0]?.id ?? '')
  const [direction, setDirection] = useState<'at_least' | 'at_most'>('at_least')
  const [target, setTarget] = useState('')
  const [period, setPeriod] = useState<'day' | 'week'>('day')
  const [tried, setTried] = useState(false)
  const add = useAct(services.lifestyle.addGoal, { success: 'Đã đặt mục tiêu' })
  const m = measureOf(pillar, measure)
  const dir = m?.limit ? direction : 'at_least'
  const ok = /^\d+([.,]\d)?$/.test(target.trim()) && Number(target.replace(',', '.')) > 0 && Number(target.replace(',', '.')) <= 1_000_000
  return (
    <Card className="flex flex-col gap-3" data-testid="goal-form">
      <h2 className="font-title text-title-sm">Đặt mục tiêu của bạn</h2>
      <Select label="Bạn muốn theo dõi" value={measure} onChange={(e) => { setMeasure(e.target.value); setDirection('at_least') }}>{measures.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
      {m?.limit && <Select label="Kiểu mục tiêu" value={direction} onChange={(e) => setDirection(e.target.value as 'at_least' | 'at_most')}><option value="at_least">Ít nhất</option><option value="at_most">Nhiều nhất (giới hạn bạn tự chọn)</option></Select>}
      <Input label={`Mức bạn chọn${m?.unit ? ` (${m.unit})` : ''}`} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} error={tried && !ok ? 'Nhập một số lớn hơn 0' : undefined} />
      <Select label="Tính theo" value={period} onChange={(e) => setPeriod(e.target.value as 'day' | 'week')}><option value="day">Mỗi ngày</option><option value="week">Mỗi tuần (thứ Hai–Chủ nhật)</option></Select>
      <Button full disabled={add.pending} onClick={async () => { setTried(true); if (!ok) return; if (await add.attempt({ pillar, measure, direction: dir, target: Number(target.replace(',', '.')), period })) { setTarget(''); setTried(false) } }}>Đặt mục tiêu</Button>
      <p className="font-label text-label-sm text-secondary-text text-pretty">Mức do bạn tự chọn; PUSO không đề xuất con số và không đánh giá bạn.</p>
    </Card>
  )
}

export function GoalsSection({ pillar }: { pillar: LogPillar }) {
  const q = useSvc(['lifestyle', 'goals', 'self', pillar], () => services.lifestyle.listGoals('self', pillar))
  const consent = useSvc(['lifestyle', 'consent'], () => services.lifestyle.consentGranted())
  const upd = useAct(services.lifestyle.updateGoal, { success: 'Đã cập nhật mục tiêu' })
  return (
    <Section title="Mục tiêu của bạn">
      <div className="flex flex-col gap-3" data-testid="lifestyle-goals">
        <QueryBoundary q={q}>{(gs) => {
          const shown = gs.filter((g) => g.status !== 'archived')
          return shown.length === 0 ? <p className="font-body text-body-md text-secondary-text">Bạn chưa đặt mục tiêu nào cho trụ cột này.</p>
            : <Card><ul className="divide-y divide-border-subtle">{shown.map((g) => <GoalRow key={g.id} g={g} busy={upd.pending} onStatus={(status) => void upd.run(g.id, { status })} />)}</ul></Card>
        }}</QueryBoundary>
        {consent.data === false
          ? <NoticeBanner tone="missing" icon="lock" title="Cần đồng ý ghi nhận lối sống" body="Để đặt mục tiêu, hãy đồng ý lưu dữ liệu lối sống tự khai ở màn Ghi nhận." />
          : <AddGoal pillar={pillar} />}
        {consent.data === false && <LinkButton to={`/lifestyle/${pillar}/log`} variant="outline">Đi tới Ghi nhận</LinkButton>}
      </div>
    </Section>
  )
}
