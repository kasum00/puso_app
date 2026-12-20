import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { services } from '@/services'
import { eco } from '@/services/http/companion'
import type { MemberId } from '@/types/domain'
import { LIVE, Live, NoServer, useLive, when } from '@/features/plus/live'
import { MemberSelect, apiId } from '../kitchenShared'

/** Báo cáo 1 trang cho bác sĩ, in hoặc lưu PDF. Mọi dòng là dữ liệu đã lưu trên máy chủ PUSO; thiếu thì ghi "chưa có". */
export default function DoctorReport() {
  const [member, setMember] = useState<MemberId>('self')
  const fam = useLive(['family'], () => services.family.listMembers())
  const meds = useLive(['meds', member], () => services.medication.list(member))
  const logs = useLive(['doselogs', member], () => services.medication.logs(member))
  const bp = useLive(['bp30', member], () => services.health.getSeries(member, 'bloodPressure', '30d'))
  const ex = useLive(['exercises', member], () => eco.exercises(apiId(member)))
  const council = useLive(['council', member], () => eco.councils(apiId(member)))
  const who = fam.data?.find((m) => m.id === member)
  const chair = ex.data?.items.find((r) => r.exerciseId === 'steadi-30s')
  const approved = council.data?.find((c) => c.status === 'approved' || c.status === 'edited')
  return (
    <>
      <SubHeader title="Báo cáo cho bác sĩ" subtitle="1 trang, in hoặc lưu PDF" back="/careloop" right={LIVE ? <Button variant="soft" icon="print" onClick={() => window.print()} className="px-3">In</Button> : undefined} />
      <main className="px-page-margin flex flex-col gap-4">
        {!LIVE ? <NoServer /> : <>
          <div className="no-print"><MemberSelect label="Báo cáo của" value={member} onChange={setMember} /></div>
          <article className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3 print:border-0">
            <header><h1 className="font-title text-title-lg">{who ? `${who.fullName}${who.age ? `, ${who.age} tuổi` : ''}` : 'Báo cáo theo dõi tại nhà'}</h1>
              <p className="font-label text-label-md text-secondary-text">Lập lúc {when(new Date().toISOString())} • thuốc 14 ngày, huyết áp 30 ngày</p></header>
            <section><h2 className="font-title text-title-md">Thuốc và tuân thủ</h2>
              <Live q={meds} isEmpty={(d) => d.length === 0} empty="Chưa có thuốc trong lịch.">
                {(d) => <table className="w-full font-body text-body-md"><thead><tr className="text-left font-label text-label-md text-secondary-text"><th>Thuốc</th><th>Đã uống / cữ đã qua</th></tr></thead>
                  <tbody>{d.map((m) => { const l = (logs.data ?? []).filter((x) => x.medicationId === m.id && x.status !== 'pending'); const t = l.filter((x) => x.status === 'taken').length
                    return <tr key={m.id}><td>{m.name} {m.dose} <span className="text-secondary-text">{m.slot}</span></td><td className="tabular-nums">{l.length ? `${t}/${l.length}` : 'chưa có cữ'}</td></tr> })}</tbody></table>}
              </Live></section>
            <section><h2 className="font-title text-title-md">Huyết áp (trung bình theo ngày)</h2>
              <Live q={bp} isEmpty={(d) => d.length === 0} empty="Chưa có số đo huyết áp trong 30 ngày.">
                {(d) => <ul className="grid grid-cols-3 gap-x-3 font-label text-label-md tabular-nums">{d.map((p) => <li key={p.label}>{p.label}: {Math.round(p.value)}{p.value2 != null ? `/${Math.round(p.value2)}` : ''}</li>)}</ul>}
              </Live></section>
            <ul className="font-body text-body-md list-disc pl-5">
              <li>Bài đứng lên ngồi xuống 30 giây (STEADI): {chair ? `${chair.reps} lần ngày ${when(chair.performedAt)}${chair.usedArms ? ', có chống tay' : ''}${chair.steadi?.below ? `, dưới mức tham chiếu (< ${chair.steadi.cut})` : chair.steadi?.below === false ? ', đạt mức tham chiếu' : ''}` : 'chưa làm'}</li>
              <li>Hội đồng AI: {approved ? `bác sĩ đã duyệt ngày ${when(approved.decidedAt)}: ${approved.message ?? ''}` : 'chưa có đề xuất được bác sĩ duyệt'}</li>
            </ul>
            <p className="font-label text-label-sm text-secondary-text">Báo cáo do PUSO tổng hợp từ dữ liệu theo dõi tại nhà, không phải chẩn đoán.</p>
          </article>
        </>}
      </main>
    </>
  )
}
