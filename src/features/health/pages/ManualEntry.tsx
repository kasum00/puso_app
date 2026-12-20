import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { useActiveMember } from '@/components/health/PersonSwitcher'
import { Button } from '@/components/ui/Button'
import { Section } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Controls'
import { ConfirmDialog } from '@/components/ui/Overlays'
import { Icon } from '@/components/ui/Icon'
import { NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import {
  nowLocal, MANUAL_METRICS, MANUAL_ORDER, contextLabel, fmtManualValue, fmtMeasuredAt, isManualMetric, referenceNote, unitOf, validateManual,
  type ManualInput,
} from '@/utils/manualMetrics'
import type { ManualMeasurement, ManualMetric } from '@/types/domain'

type Form = { value: string; value2: string; pulse: string; date: string; time: string; context: '' | NonNullable<ManualMeasurement['context']>; note: string }
const empty = (): Form => ({ value: '', value2: '', pulse: '', date: nowLocal().slice(0, 10), time: nowLocal().slice(11), context: '', note: '' })
const num = (s: string) => (s.trim() === '' ? undefined : Number(s.trim().replace(',', '.')))
/** Giấc ngủ nhập theo giờ + phút cho dễ dùng, lưu dưới dạng phút. */
const toForm = (m: ManualMeasurement): Form => ({
  value: m.metric === 'sleep' ? String(Math.floor(m.value / 60)) : String(m.value).replace('.', ','), value2: m.metric === 'sleep' ? String(m.value % 60) : m.value2 !== undefined ? String(m.value2) : '',
  pulse: m.pulse !== undefined ? String(m.pulse) : '', date: m.measuredAt.slice(0, 10), time: m.measuredAt.slice(11), context: m.context ?? '', note: m.note ?? '',
})
function toInput(metric: ManualMetric, f: Form): ManualInput {
  const sleep = metric === 'sleep'
  const value = sleep ? (num(f.value) === undefined && num(f.value2) === undefined ? Number.NaN : (num(f.value) ?? 0) * 60 + (num(f.value2) ?? 0)) : num(f.value) ?? Number.NaN
  return { value, value2: sleep ? undefined : num(f.value2), pulse: num(f.pulse), measuredAt: `${f.date}T${f.time}`, context: metric === 'glucose' && f.context ? f.context : undefined, note: f.note.trim() || undefined }
}

export default function ManualEntry() {
  const nav = useNavigate(); const [sp, setSp] = useSearchParams()
  const { id, member } = useActiveMember()
  const metric: ManualMetric = isManualMetric(sp.get('type')) ? (sp.get('type') as ManualMetric) : 'bloodPressure'
  const cfg = MANUAL_METRICS[metric]
  const list = useSvc(['manual', id, metric], () => services.health.listManual(id, metric))
  const [editing, setEditing] = useState<ManualMeasurement | null>(null)
  const [f, setF] = useState<Form>(empty); const [touched, setTouched] = useState(false)
  const [del, setDel] = useState<ManualMeasurement | null>(null)
  const add = useAct(services.health.addManual, { success: 'Đã lưu số đo (người dùng nhập)' })
  const upd = useAct(services.health.updateManual, { success: 'Đã cập nhật số đo' })
  const rm = useAct(services.health.deleteManual, { success: 'Đã xóa số đo' })
  useEffect(() => { setEditing(null); setF(empty()); setTouched(false) }, [metric, id])

  const input = toInput(metric, f)
  const errors = useMemo(() => validateManual(metric, input), [metric, input.value, input.value2, input.pulse, input.measuredAt, input.note]) // eslint-disable-line react-hooks/exhaustive-deps
  const show = (k: keyof typeof errors) => (touched ? errors[k] : undefined)
  const ref = Object.keys(errors).length === 0 ? referenceNote({ metric, value: input.value, value2: input.value2, context: input.context }) : null
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setTouched(true)
    if (Object.keys(errors).length) return
    const r = editing ? await upd.run(editing.id, input) : await add.run(id, metric, input)
    if (r) { setEditing(null); setF(empty()); setTouched(false) }
  }
  const who = id === 'self' ? 'Của tôi' : `${member?.relationLabel ?? ''} • ${member?.fullName ?? ''}`
  const detail = ({ bloodPressure: '/health/vitals/bloodPressure', heartRate: '/health/vitals/heartRate', spo2: '/health/vitals/spo2', sleep: '/health/vitals/sleep', temperature: '/health/vitals/temperature' } as Partial<Record<ManualMetric, string>>)[metric]

  return (
    <>
      <SubHeader title="Nhập chỉ số thủ công" subtitle={who} back="/health" />
      <main className="px-page-margin flex flex-col gap-section">
        <div role="tablist" aria-label="Loại chỉ số" className="flex flex-wrap gap-2">
          {MANUAL_ORDER.map((m) => (
            <button key={m} type="button" role="tab" aria-selected={m === metric} onClick={() => setSp({ type: m }, { replace: true })}
              className={cn('min-h-[44px] px-4 rounded-full border font-label text-label-md inline-flex items-center gap-1', m === metric ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle text-primary-text')}>
              <Icon name={MANUAL_METRICS[m].icon} className="text-[1.125rem]" />{MANUAL_METRICS[m].short}</button>))}
        </div>

        <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label={`Nhập ${cfg.label.toLowerCase()}`}>
          {editing && <NoticeBanner tone="missing" icon="edit" title="Đang sửa số đo" body={`${fmtManualValue(editing)} ${unitOf(metric)} • ${fmtMeasuredAt(editing.measuredAt)}`} />}
          {metric === 'sleep' ? (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Số giờ ngủ" inputMode="numeric" value={f.value} onChange={set('value')} error={show('value')} />
              <Input label="Số phút" inputMode="numeric" value={f.value2} onChange={set('value2')} hint="0–59" />
            </div>
          ) : (
            <div className={cn('grid gap-3', cfg.secondary ? 'grid-cols-2' : 'grid-cols-1')}>
              <Input label={`${cfg.primary.label} (${cfg.unit})`} inputMode="decimal" value={f.value} onChange={set('value')} error={show('value')} />
              {cfg.secondary && <Input label={`${cfg.secondary.label} (${cfg.unit})`} inputMode="numeric" value={f.value2} onChange={set('value2')} error={show('value2')} />}
            </div>)}
          {cfg.pulse && <Input label="Nhịp tim đi kèm (bpm) — không bắt buộc" inputMode="numeric" value={f.pulse} onChange={set('pulse')} error={show('pulse')} />}
          {metric === 'glucose' && (
            <Select label="Thời điểm so với bữa ăn" value={f.context} onChange={set('context')}>
              <option value="">Không rõ</option>{Object.entries(contextLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>)}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Ngày đo" type="date" value={f.date} max={nowLocal().slice(0, 10)} onChange={set('date')} error={show('measuredAt')} />
            <Input label="Giờ đo" type="time" value={f.time} onChange={set('time')} />
          </div>
          <Input label="Ghi chú — không bắt buộc" value={f.note} maxLength={200} onChange={set('note')} error={show('note')} placeholder="Ví dụ: đo sau khi ngồi nghỉ 5 phút" />
          {ref && <NoticeBanner tone={ref.tone === 'attention' ? 'attention' : 'missing'} icon="info" title="Ghi chú tham khảo" body={`${ref.text} Đây không phải chẩn đoán.`} />}
          <div className="bg-missing-surface rounded-md p-3"><p className="font-label text-label-sm text-secondary-text">Nguồn dữ liệu</p><p className="font-label text-label-lg text-on-missing-surface">Người dùng nhập — chưa được thiết bị hay nhân viên y tế xác minh</p></div>
          <div className="flex gap-3">
            {editing && <Button type="button" variant="outline" full onClick={() => { setEditing(null); setF(empty()); setTouched(false) }}>Hủy sửa</Button>}
            <Button type="submit" full disabled={add.pending || upd.pending}>{editing ? 'Lưu thay đổi' : 'Lưu số đo'}</Button>
          </div>
        </form>

        <Section title={`Số đo ${cfg.short.toLowerCase()} đã nhập`} action={detail ? <button type="button" onClick={() => nav(detail)} className="font-label text-label-lg text-primary-dark min-h-[44px]">Xem biểu đồ</button> : undefined}>
          <QueryBoundary q={list} skeleton={<div className="skeleton h-24" />}>{(items) => items.length === 0
            ? <p className="font-body text-body-md text-secondary-text">Chưa có số đo nhập tay nào.</p>
            : (
              <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
                {items.map((m) => (
                  <li key={m.id} className="p-4 flex items-center gap-2 min-h-[64px]">
                    <div className="flex-1 min-w-0">
                      <p className="font-title text-title-md tabular-nums">{fmtManualValue(m)} <span className="font-label text-label-sm text-secondary-text">{unitOf(m.metric)}</span></p>
                      <p className="font-label text-label-sm text-secondary-text">{fmtMeasuredAt(m.measuredAt)} • Người dùng nhập{m.context ? ` • ${contextLabel[m.context]}` : ''}{m.updatedAt ? ' • đã sửa' : ''}</p>
                      {m.note && <p className="font-label text-label-sm text-secondary-text break-words">“{m.note}”</p>}
                    </div>
                    <button type="button" aria-label={`Sửa số đo ${fmtManualValue(m)}`} onClick={() => { setEditing(m); setF(toForm(m)); setTouched(false); window.scrollTo({ top: 0 }) }} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full"><Icon name="edit" /></button>
                    <button type="button" aria-label={`Xóa số đo ${fmtManualValue(m)}`} onClick={() => setDel(m)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-on-attention-surface"><Icon name="delete" /></button>
                  </li>))}
              </ul>)}</QueryBoundary>
        </Section>
        <ConfirmDialog open={!!del} title="Xóa số đo này?" message={del ? `${fmtManualValue(del)} ${unitOf(del.metric)} • ${fmtMeasuredAt(del.measuredAt)} sẽ bị xóa khỏi lịch sử, biểu đồ và báo cáo.` : ''} confirmLabel="Xóa" danger
          onCancel={() => setDel(null)} onConfirm={() => { if (del) { void rm.run(del.id); if (editing?.id === del.id) { setEditing(null); setF(empty()) } } setDel(null) }} />
      </main>
    </>
  )
}
