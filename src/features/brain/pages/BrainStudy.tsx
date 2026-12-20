/** B2 — Một ca MRI: chia sẻ với cơ sở có bác sĩ đọc, xin gợi ý AI cho bác sĩ, đọc kết quả bác sĩ đã ký. */
import { useParams, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Select } from '@/components/ui/Controls'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { FINDING, RUN_STATUS, USER_NOTE } from '../labels'

export default function BrainStudy() {
  const { studyId = '' } = useParams()
  const nav = useNavigate()
  const q = useSvc(['imaging', studyId], () => services.imaging.get(studyId))
  const providers = useSvc(['providers'], () => services.appointment.providers())
  const consentShare = useSvc(['consent', 'provider_sharing'], () => services.imaging.consentGranted('provider_sharing'))
  const consentAi = useSvc(['consent', 'imaging_ai'], () => services.imaging.consentGranted('imaging_ai'))
  const [provider, setProvider] = useState('')
  const grant = useAct((p: 'imaging_ai' | 'provider_sharing') => services.imaging.grantConsent(p), { success: 'Đã ghi nhận đồng ý.' })
  const share = useAct((p: string) => services.imaging.share(studyId, p), { success: 'Đã chia sẻ với cơ sở y tế.' })
  const unshare = useAct((p: string) => services.imaging.unshare(studyId, p), { success: 'Đã ngừng chia sẻ.' })
  const analyse = useAct(() => services.imaging.requestAnalysis(studyId), { success: 'Đã gửi ảnh để AI chuẩn bị gợi ý cho bác sĩ.' })
  const remove = useAct(() => services.imaging.remove(studyId), { success: 'Đã xóa ca MRI.' })
  return (
    <>
      <SubHeader title="Ca MRI não" back="/brain" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(s) => (<>
          <Card className="flex flex-col gap-1">
            <span className="font-title text-title-md">{s.title}{s.studyDate ? ` • ${s.studyDate}` : ''}</span>
            {s.series.length > 0 && <span className="font-label text-label-sm text-secondary-text">Chuỗi xung: {s.series.map((x) => `${x.sequence} (${x.slices} lát)`).join(', ')}</span>}
            <span className="font-label text-label-sm" data-testid="run-status">{s.analysis ? RUN_STATUS[s.analysis.status] : 'Chưa yêu cầu gợi ý AI'}</span>
          </Card>

          <section className="flex flex-col gap-2" aria-label="Kết quả bác sĩ">
            <h2 className="font-title text-title-md">Kết quả bác sĩ</h2>
            {s.reviews.length === 0 ? <p className="font-body text-body-md text-secondary-text">Chưa có kết quả. Kết quả chỉ có sau khi bác sĩ của cơ sở bạn chia sẻ đọc và ký.</p>
              : s.reviews.map((r) => (
                <Card key={r.id} className="flex flex-col gap-1" data-testid="review">
                  <span className="font-title text-title-sm">{FINDING[r.finding]}</span>
                  <p className="font-body text-body-md whitespace-pre-line">{r.reportText}</p>
                  {r.recommendation && <p className="font-body text-body-md"><b>Khuyến nghị:</b> {r.recommendation}</p>}
                  <span className="font-label text-label-sm text-secondary-text">{r.reviewerName} • {r.providerName} • {new Date(r.signedAt).toLocaleString('vi-VN')}{r.supersedesId ? ' • bản đính chính' : ''}</span>
                </Card>))}
          </section>

          <section className="flex flex-col gap-2" aria-label="Chia sẻ">
            <h2 className="font-title text-title-md">Chia sẻ với bác sĩ</h2>
            {s.shares.map((x) => <div key={x.providerId} className="flex items-center justify-between gap-2"><span>{x.providerName}</span><Button variant="outline" onClick={() => void unshare.run(x.providerId)}>Ngừng chia sẻ</Button></div>)}
            {consentShare.data === false ? <Button variant="soft" onClick={() => void grant.run('provider_sharing')}>Đồng ý chia sẻ dữ liệu với cơ sở y tế</Button> : (
              <QueryBoundary q={providers}>{(list) => (
                <div className="flex gap-2 items-end">
                  <Select label="Cơ sở y tế" value={provider} onChange={(e) => setProvider(e.target.value)}>
                    <option value="">Chọn cơ sở</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                  <Button disabled={!provider || share.pending} onClick={() => void share.run(provider)}>Chia sẻ</Button>
                </div>)}
              </QueryBoundary>)}
          </section>

          <section className="flex flex-col gap-2" aria-label="Gợi ý AI cho bác sĩ">
            <h2 className="font-title text-title-md">Gợi ý AI cho bác sĩ</h2>
            <p className="font-body text-body-md text-secondary-text">{USER_NOTE}</p>
            {consentAi.data === false ? <Button variant="soft" onClick={() => void grant.run('imaging_ai')}>Đồng ý cho AI xử lý ảnh MRI</Button>
              : <Button disabled={!s.shares.length || analyse.pending} onClick={() => void analyse.run()}>{s.shares.length ? 'Gửi ảnh để AI chuẩn bị gợi ý' : 'Hãy chia sẻ với bác sĩ trước'}</Button>}
          </section>

          <Button variant="outline" icon="delete" onClick={() => void remove.attempt().then((ok) => { if (ok) nav('/brain') })}>Xóa ca MRI</Button>
        </>)}</QueryBoundary>
      </main>
    </>
  )
}
