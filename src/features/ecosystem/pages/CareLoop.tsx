import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { LinkButton, Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { services } from '@/services'
import { companion, eco, type Careloop as CL, type LoopDose, type LoopSettings } from '@/services/http/companion'
import type { MemberId } from '@/types/domain'
import { FormError, LIVE, Live, NoServer, useAct, useLive, when } from '@/features/plus/live'
import { preDoseCheck } from '../engine/careloop'
import { MemberSelect, apiId } from '../kitchenShared'

const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
type Step = 'upcoming' | 'band' | 'phone' | 'family' | 'late' | 'taken' | 'skipped'
/** Bậc nhắc hiện tại của một cữ, tính từ giờ thật và cài đặt gia đình đã lưu trên máy chủ. */
export function stepOf(d: LoopDose, s: LoopSettings, now = Date.now()): Step {
  if (d.status === 'taken') return 'taken'
  if (d.status === 'skipped' || d.status === 'missed') return 'skipped'
  const min = (now - new Date(d.scheduledFor).getTime()) / 60_000
  if (min < 0) return 'upcoming'
  if (min >= s.missAfterMin) return 'late'
  if (min >= s.familyAfterMin) return 'family'
  if (min >= s.phoneAfterMin) return 'phone'
  return 'band'
}
export const STEP_TEXT: Record<Step, string> = {
  upcoming: 'Chưa tới giờ', band: 'Vòng tay rung nhắc', phone: 'Điện thoại phát giọng người thân', family: 'Đã tới bậc báo gia đình',
  late: 'Quá giờ, chưa có xác nhận', taken: 'Đã uống', skipped: 'Bỏ qua cữ này',
}
const TONE = { urgent: 'bg-urgent-surface text-on-urgent-surface', attention: 'bg-attention-surface text-on-attention-surface', stable: 'bg-stable-surface text-on-stable-surface' }
const ROLE: Record<string, string> = { caregiver: 'người chăm sóc', family: 'người nhà' }

function Settings({ s }: { s: LoopSettings }) {
  const [f, setF] = useState({ phone: String(s.phoneAfterMin), family: String(s.familyAfterMin), miss: String(s.missAfterMin), sysMin: String(s.bpRange?.sysMin ?? ''), sysMax: String(s.bpRange?.sysMax ?? ''), doctor: s.bpRange?.doctorName ?? '' })
  const save = useAct((b: LoopSettings) => eco.putSettings(b), [['careloop']])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const hasRange = f.sysMin !== '' || f.sysMax !== '' || f.doctor !== ''
  const submit = () => void save.run({ phoneAfterMin: Number(f.phone), familyAfterMin: Number(f.family), missAfterMin: Number(f.miss), maxDeferMin: s.maxDeferMin, postWatchMin: s.postWatchMin,
    bpRange: hasRange ? { sysMin: Number(f.sysMin), sysMax: Number(f.sysMax), doctorName: f.doctor.trim(), source: 'doctor_instruction' } : null }).catch(() => undefined)
  return (
    <details className="bg-card-surface border border-border-subtle rounded-xl p-4">
      <summary className="cursor-pointer font-title text-title-md min-h-[32px]">Cài đặt nhắc thuốc{s.isDefault ? ' (chưa lưu, đang theo mặc định của ứng dụng)' : ''}</summary>
      <div className="flex flex-col gap-3 mt-3">
        <div className="grid grid-cols-3 gap-2">
          <Input label="Gọi điện sau (phút)" inputMode="numeric" value={f.phone} onChange={set('phone')} />
          <Input label="Báo gia đình sau" inputMode="numeric" value={f.family} onChange={set('family')} />
          <Input label="Coi là quá giờ sau" inputMode="numeric" value={f.miss} onChange={set('miss')} />
        </div>
        <p className="font-label text-label-md text-secondary-text">Khoảng huyết áp trước cữ thuốc: chỉ chép đúng lời dặn bằng văn bản của bác sĩ. Bỏ trống nếu bác sĩ chưa dặn, PUSO sẽ không kiểm tra.</p>
        <div className="grid grid-cols-2 gap-2"><Input label="Tâm thu thấp nhất" inputMode="numeric" value={f.sysMin} onChange={set('sysMin')} /><Input label="Tâm thu cao nhất" inputMode="numeric" value={f.sysMax} onChange={set('sysMax')} /></div>
        <Input label="Bác sĩ dặn" value={f.doctor} onChange={set('doctor')} />
        <FormError text={save.error} />
        <Button onClick={submit} disabled={save.busy}>Lưu cài đặt</Button>
      </div>
    </details>
  )
}

function Today({ d, member, phone }: { d: CL; member: MemberId; phone?: string }) {
  const last = useLive(['latest', member], () => companion.latest(apiId(member)))
  const take = useAct((id: string) => services.medication.setDose(id, 'taken'), [['careloop']])
  const attest = useAct((id: string) => eco.attest(id, 'family'), [['careloop']])
  const self = member === 'self'
  const steps = d.doses.map((x) => ({ x, st: stepOf(x, d.settings) }))
  const open = steps.filter((s) => ['band', 'phone', 'family', 'late'].includes(s.st))
  const taken = steps.filter((s) => s.st === 'taken').length
  const due = steps.filter((s) => s.st !== 'upcoming').length
  const tone = open.some((s) => s.st === 'family' || s.st === 'late') ? 'urgent' : open.length ? 'attention' : 'stable'
  const bp = last.data?.find((v) => v.metric === 'blood_pressure')
  const pre = d.settings.bpRange ? preDoseCheck('huyết áp', bp?.value, d.settings.bpRange) : null
  if (d.doses.length === 0) return <p className="font-body text-body-md bg-missing-surface rounded-xl p-4">Hôm nay không có cữ thuốc nào trong lịch. Thêm thuốc ở mục <Link to="/medications" className="underline">Thuốc</Link>.</p>
  return <>
    <section aria-live="polite" className={`rounded-xl p-4 flex flex-col gap-2 ${TONE[tone]}`}>
      <p className="font-title text-title-lg flex items-center gap-2"><Icon name={tone === 'stable' ? 'check_circle' : 'schedule'} filled />{open.length ? `${open.length} cữ chưa xác nhận` : `Đã uống ${taken}/${due} cữ tới giờ này`}</p>
      {open.length > 0 && !self && phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-card-surface text-dark-ink font-label text-label-lg self-start"><Icon name="call" />Gọi điện hỏi thăm</a>}
    </section>
    {pre && <section className="bg-attention-surface text-on-attention-surface rounded-xl p-4 flex gap-3"><Icon name="monitor_heart" /><div><p className="font-body text-body-md">{pre.text}</p><p className="font-label text-label-sm mt-1">Khoảng do {d.settings.bpRange?.doctorName} dặn{bp ? `; số đo lúc ${when(bp.measuredAt)}` : ''}</p></div></section>}
    <ul className="flex flex-col gap-3">{steps.map(({ x, st }) => (
      <li key={x.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex flex-col gap-2">
        <div className="flex justify-between gap-2"><h3 className="font-title text-title-md">{x.medication}{x.doseText ? ` ${x.doseText}` : ''}</h3><span className="font-metric text-label-lg tabular-nums">{hm(x.scheduledFor)}</span></div>
        <p className="font-label text-label-md">{st === 'taken' && x.takenAt ? `Đã uống lúc ${hm(x.takenAt)}` : STEP_TEXT[st]}</p>
        {x.attestations.length > 0 && <p className="font-label text-label-sm text-secondary-text">{x.attestations.map((a) => `${a.by} (${ROLE[a.role] ?? a.role}) xác nhận đã thấy lúc ${hm(a.at)}`).join('; ')}</p>}
        {st !== 'taken' && st !== 'upcoming' && (self
          ? <Button variant="soft" icon="check" disabled={take.busy} onClick={() => void take.run(x.id).catch(() => undefined)}>Tôi đã uống</Button>
          : <Button variant="soft" icon="visibility" disabled={attest.busy} onClick={() => void attest.run(x.id).catch(() => undefined)}>Tôi đã thấy uống (ghi riêng, không sửa cữ)</Button>)}
      </li>))}</ul>
    <FormError text={take.error ?? attest.error} />
    <p className="font-label text-label-sm text-secondary-text">{d.note}</p>
  </>
}

export default function CareLoop() {
  const [member, setMember] = useState<MemberId>('self')
  const q = useLive(['careloop', member], () => eco.careloop(apiId(member)))
  const fam = useLive(['family'], () => services.family.listMembers())
  const phone = fam.data?.find((m) => m.id === member)?.phone
  return (
    <>
      <SubHeader title="CareLoop thuốc" subtitle="Tự lo được, người thân yên tâm" back="/eco" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <MemberSelect value={member} onChange={setMember} />}
        <Live q={q}>{(d) => <>
          <Today d={d} member={member} phone={phone} />
          {member === 'self' && <Settings key={JSON.stringify(d.settings)} s={d.settings} />}
        </>}</Live>
        <section className="grid grid-cols-2 gap-3">
          <LinkButton to="/careloop/elder" icon="elderly" variant="soft">Màn hình chữ lớn</LinkButton>
          <LinkButton to="/careloop/caregiver" icon="checklist" variant="soft">Người chăm sóc</LinkButton>
          <LinkButton to="/careloop/voices" icon="mic" variant="soft">Giọng người thân</LinkButton>
          <LinkButton to="/careloop/report" icon="description" variant="soft">Báo cáo bác sĩ</LinkButton>
        </section>
        <p className="font-label text-label-sm text-secondary-text">PUSO chỉ nhắc theo lịch bác sĩ kê, không tự đổi, ngưng hay thêm liều. <Link to="/learn/meds-elder" className="underline">Học: chăm người dùng nhiều thuốc</Link></p>
      </main>
    </>
  )
}
