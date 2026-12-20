import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { companion, eco } from '@/services/http/companion'
import type { MemberId } from '@/types/domain'
import { FormError, LIVE, Live, NoServer, useAct, useLive, when } from '@/features/plus/live'
import { MemberSelect, apiId } from '../kitchenShared'
import { STEP_TEXT, stepOf } from './CareLoop'

const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
const NAME: Record<string, string> = { heart_rate: 'Nhịp tim', blood_pressure: 'Huyết áp', spo2: 'SpO₂', temperature: 'Nhiệt độ da', hrv: 'HRV', stress_index: 'Căng thẳng', steps: 'Bước chân', sleep: 'Giấc ngủ', glucose: 'Đường huyết', weight: 'Cân nặng' }
const SRC: Record<string, string> = { device: 'vòng tay', watch: 'vòng tay', manual: 'tự nhập', cuff: 'máy đo' }

/**
 * Người chăm sóc: xem cữ thuốc và số đo gần nhất của người mình chăm (theo quyền người đó cấp),
 * xác nhận "tôi đã cho uống" như một lời chứng riêng. Lời chứng KHÔNG sửa cữ thuốc của người bệnh (BD-117).
 */
export default function Caregiver() {
  const [member, setMember] = useState<MemberId>('self')
  const loop = useLive(['careloop', member], () => eco.careloop(apiId(member)))
  const latest = useLive(['latest', member], () => companion.latest(apiId(member)))
  const attest = useAct((id: string) => eco.attest(id, 'caregiver'), [['careloop']])
  return (
    <>
      <SubHeader title="Việc chăm sóc hôm nay" subtitle="Cho người chăm sóc và con cháu" back="/careloop" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <MemberSelect label="Người được chăm" value={member} onChange={setMember} />}
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Cữ thuốc hôm nay</h2>
          <Live q={loop} isEmpty={(d) => d.doses.length === 0} empty="Hôm nay không có cữ thuốc nào trong lịch.">
            {(d) => <ul className="flex flex-col gap-2">{d.doses.map((x) => { const st = stepOf(x, d.settings); return (
              <li key={x.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex flex-col gap-2">
                <div className="flex justify-between gap-2"><span className="font-title text-title-md">{x.medication}{x.doseText ? ` ${x.doseText}` : ''}</span><span className="font-metric text-label-lg tabular-nums">{hm(x.scheduledFor)}</span></div>
                <p className="font-label text-label-md">{st === 'taken' && x.takenAt ? `Đã uống lúc ${hm(x.takenAt)}` : STEP_TEXT[st]}</p>
                {x.attestations.map((a) => <p key={a.at} className="font-label text-label-sm text-secondary-text">{a.by} xác nhận lúc {hm(a.at)}</p>)}
                {st !== 'upcoming' && st !== 'taken' && <Button variant="soft" icon="check" disabled={attest.busy} onClick={() => void attest.run(x.id).catch(() => undefined)}>Tôi đã cho uống</Button>}
              </li>) })}</ul>}
          </Live>
          <FormError text={attest.error} />
        </section>
        <section className="bg-soft-mint rounded-xl p-4 flex flex-col gap-2">
          <h2 className="font-title text-title-md flex items-center gap-2"><Icon name="watch" />Số đo gần nhất</h2>
          <Live q={latest} isEmpty={(d) => d.length === 0} empty="Chưa có số đo nào.">
            {(d) => <ul className="flex flex-col gap-1 font-body text-body-md">{d.map((x) => (
              <li key={`${x.metric}-${x.variant ?? ''}`} className="flex justify-between gap-2"><span>{NAME[x.metric] ?? x.metric}</span>
                <span className="tabular-nums text-right">{x.value2 != null ? `${Math.round(x.value)}/${Math.round(x.value2)}` : Math.round(x.value * 10) / 10} {x.unit} <span className="font-label text-label-sm text-secondary-text">({SRC[x.source] ?? x.source}, {when(x.measuredAt)}{x.stale ? ', đã cũ' : ''})</span></span></li>))}</ul>}
          </Live>
          <p className="font-label text-label-sm text-on-soft-mint">Số từ vòng tay tự đồng bộ, người chăm sóc không phải gõ lại. Người bệnh tự ghi số đo trong mục Ghi nhanh.</p>
        </section>
      </main>
    </>
  )
}
