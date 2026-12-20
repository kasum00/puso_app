/** L6 — Nhắc nhở lối sống: lời nhắc lặp lại chỉ trong ứng dụng, do chính bạn đặt. Không SMS/push; không nói đã ghi hay chưa ghi; trụ cột riêng tư không được gọi tên trong thông báo. */
import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Controls'
import { EmptyState, NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { LifestyleReminderInfo } from '@/types/domain'
import { cn } from '@/utils/format'
import { PILLARS, WEEKDAYS, fmtDateTime, isSensitive, pillarOf } from '../shared'

const daysText = (ds: number[]) => (ds.length === 7 ? 'Mỗi ngày' : WEEKDAYS.filter((w) => ds.includes(w.id)).map((w) => w.label).join(', '))

function Row({ r, busy, onToggle, onDelete }: { r: LifestyleReminderInfo; busy: boolean; onToggle: () => void; onDelete: () => void }) {
  const p = pillarOf(r.pillar)
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="lifestyle-reminder">
      <div className="min-w-0">
        <p className="font-body text-body-lg text-dark-ink">{p.label} • {r.localTime}</p>
        <p className="font-label text-label-sm text-secondary-text">{daysText(r.weekdays)} • {r.enabled ? (r.nextDueAt ? `Lần tới ${fmtDateTime(r.nextDueAt)}` : 'Đang bật') : 'Đang tắt'}{isSensitive(r.pillar) ? ' • Riêng tư' : ''}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" disabled={busy} onClick={onToggle} aria-label={`${r.enabled ? 'Tắt' : 'Bật'} nhắc ${p.label} ${r.localTime}`}>{r.enabled ? 'Tắt' : 'Bật'}</Button>
        <Button variant="ghost" disabled={busy} onClick={onDelete} aria-label={`Xóa nhắc ${p.label} ${r.localTime}`}>Xóa</Button>
      </div>
    </li>
  )
}

function AddReminder() {
  const [pillar, setPillar] = useState(PILLARS[0]?.id ?? 'nutrition')
  const [time, setTime] = useState('08:00')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7])
  const add = useAct(services.lifestyle.addReminder, { success: 'Đã đặt nhắc nhở' })
  const ok = /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && days.length > 0
  return (
    <Card className="flex flex-col gap-3" data-testid="reminder-form">
      <h3 className="font-title text-title-sm">Thêm nhắc nhở</h3>
      <Select label="Trụ cột" value={pillar} onChange={(e) => setPillar(e.target.value as typeof pillar)}>{PILLARS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
      <Input label="Giờ nhắc" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      <div role="group" aria-label="Ngày trong tuần" className="flex flex-wrap gap-2">
        {WEEKDAYS.map((w) => <button key={w.id} type="button" role="checkbox" aria-checked={days.includes(w.id)} onClick={() => setDays((d) => (d.includes(w.id) ? d.filter((x) => x !== w.id) : [...d, w.id]))} className={cn('min-h-[48px] min-w-[48px] rounded-full border font-label text-label-lg', days.includes(w.id) ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'border-border-subtle text-dark-ink')}>{w.label}</button>)}
      </div>
      {!ok && <p className="font-label text-label-sm text-secondary-text">Chọn ít nhất một ngày và một giờ hợp lệ.</p>}
      <Button full disabled={add.pending || !ok} onClick={() => void add.run({ pillar, localTime: time, weekdays: [...days].sort((a, b) => a - b) })}>Đặt nhắc nhở</Button>
    </Card>
  )
}

export default function LifestyleReminders() {
  const q = useSvc(['lifestyle', 'reminders'], () => services.lifestyle.listReminders())
  const consent = useSvc(['lifestyle', 'consent'], () => services.lifestyle.consentGranted())
  const upd = useAct(services.lifestyle.updateReminder, { success: 'Đã cập nhật nhắc nhở' })
  const del = useAct(services.lifestyle.deleteReminder, { success: 'Đã xóa nhắc nhở' })
  return (
    <>
      <SubHeader title="Nhắc nhở lối sống" back="/lifestyle" />
      <main className="px-page-margin flex flex-col gap-section">
        <NoticeBanner tone="missing" icon="notifications" title="Chỉ là lời nhắc trong ứng dụng" body="Nhắc nhở hiện trong mục Thông báo vào giờ bạn đặt. PUSO không gửi SMS hay thông báo đẩy, và không nói bạn đã ghi hay chưa ghi. Với các trụ cột riêng tư, thông báo không nêu tên trụ cột." />
        <Section title="Nhắc nhở của bạn">
          <QueryBoundary q={q}>{(rs) => rs.length === 0 ? <EmptyState icon="notifications_off" title="Chưa có nhắc nhở" body="Bạn chưa đặt nhắc nhở nào. Có thể thêm bên dưới — không bắt buộc." /> : (
            <Card><ul className="divide-y divide-border-subtle">{rs.map((r) => <Row key={r.id} r={r} busy={upd.pending || del.pending} onToggle={() => void upd.run(r.id, { enabled: !r.enabled })} onDelete={() => void del.run(r.id)} />)}</ul></Card>)}</QueryBoundary>
        </Section>
        {consent.data === false
          ? <><NoticeBanner tone="missing" icon="lock" title="Cần đồng ý ghi nhận lối sống" body="Để đặt nhắc nhở, hãy đồng ý lưu dữ liệu lối sống tự khai ở màn Ghi nhận." /><LinkButton to="/lifestyle/activity/log" variant="outline">Đi tới Ghi nhận</LinkButton></>
          : <AddReminder />}
      </main>
    </>
  )
}
