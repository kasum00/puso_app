import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Controls'
import { services } from '@/services'
import type { MemberId, NudgeKind } from '@/types/domain'
import { Note } from '../components/Bits'
import { Empty, FormError, Live, useAct, useLive } from '../live'

const KINDS: { id: NudgeKind; label: string }[] = [
  { id: 'measure_bp', label: 'Nhờ đo huyết áp' }, { id: 'measure_glucose', label: 'Nhờ đo đường huyết' }, { id: 'take_meds', label: 'Nhắc uống thuốc theo lịch' }, { id: 'check_in', label: 'Hỏi thăm hôm nay thế nào' },
]

/** Nhắc người thân dựa trên dữ liệu THẬT của họ mà bạn được cấp quyền xem; gửi lời nhắc có mẫu cố định qua máy chủ (cần quyền “Gửi yêu cầu & nhắc”). */
function Seen({ m }: { m: MemberId }) {
  const bp = useLive(['bp7', m], () => services.health.getSeries(m, 'bloodPressure', '7d'))
  const adh = useLive(['adh', m], () => services.medication.adherence(m))
  return (
    <section className="bg-soft-mint rounded-xl p-4 flex flex-col gap-1">
      <p className="font-title text-title-md">Dữ liệu 7 ngày</p>
      <Live q={bp} isEmpty={(d) => d.length === 0} empty="Không có số đo huyết áp nào trong 7 ngày (hoặc bạn chưa được cấp quyền xem).">
        {(d) => <p className="font-body text-body-md">Huyết áp: {d.length} lần đo, gần nhất {d[d.length - 1]?.value}/{d[d.length - 1]?.value2} mmHg.</p>}
      </Live>
      <Live q={adh} isEmpty={(d) => d.totalDoses === 0} empty="Chưa có lịch thuốc nào (hoặc bạn chưa được cấp quyền xem).">
        {(d) => <p className="font-body text-body-md">Thuốc: đã xác nhận {d.takenDoses}/{d.totalDoses} liều trong {d.windowDays} ngày.</p>}
      </Live>
    </section>
  )
}

export default function FamilyNudges() {
  const fam = useLive(['family'], () => services.family.listMembers())
  const [who, setWho] = useState<MemberId | ''>(''); const [sent, setSent] = useState<string | null>(null)
  const send = useAct((m: MemberId, k: NudgeKind) => services.family.sendNudge(m, k))
  return (
    <>
      <SubHeader title="Nhắc người thân" subtitle="Theo dữ liệu bạn được xem" back="/family" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={fam} isEmpty={(d) => d.filter((x) => x.id !== 'self').length === 0} empty="Chưa có người thân nào trong gia đình PUSO.">
          {(d) => (
            <Select label="Người thân" value={who} onChange={(e) => { setWho(e.target.value as MemberId); setSent(null) }}>
              <option value="">Chọn người thân</option>{d.filter((x) => x.id !== 'self').map((x) => <option key={x.id} value={x.id}>{x.relationLabel}: {x.fullName}</option>)}
            </Select>)}
        </Live>
        {who ? <>
          <Seen m={who} />
          <section className="flex flex-col gap-2">{KINDS.map((k) => <Button key={k.id} variant="outline" disabled={send.busy} onClick={() => void send.run(who, k.id).then(() => setSent(k.label))}>{k.label}</Button>)}</section>
          <FormError text={send.error} />
          {sent && <p className="font-body text-body-md bg-stable-surface rounded-xl p-3">Đã gửi: {sent}.</p>}
        </> : fam.data && <Empty>Chọn một người thân để xem dữ liệu và gửi lời nhắc.</Empty>}
        <Note>Lời nhắc có mẫu cố định, không chứa lời khuyên dùng thuốc. Người nhận tự trả lời; họ có thể thu hồi quyền bất cứ lúc nào.</Note>
      </main>
    </>
  )
}
