/**
 * B4 — Bác sĩ đọc một ca MRI (Phase 43): xem gợi ý AI (kèm cảnh báo mục đích sử dụng), ký kết quả (chỉ thêm, đính chính bằng bản mới),
 * tải DiagnosticReport FHIR để đưa vào bệnh án điện tử của cơ sở. Điểm của mô hình không phải xác suất bệnh.
 */
import { useParams } from 'react-router-dom'
import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Select } from '@/components/ui/Controls'
import { QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { ImagingAiAgreement, ImagingFinding, ImagingReaderStudyInfo, ImagingRunStatus } from '@/types/domain'
import { AGREEMENT, FINDING, RUN_STATUS } from '../labels'

const num = (v: unknown, d = 2) => (typeof v === 'number' ? v.toFixed(d) : '—')
const area = 'w-full px-4 py-3 rounded-md border border-border-subtle bg-card-surface font-body text-body-md focus:border-primary-deep-teal outline-none'

function AiHint({ s }: { s: ImagingReaderStudyInfo }) {
  const run = s.aiRuns[0]
  if (!run) return <p className="font-body text-body-md text-secondary-text">Người bệnh chưa yêu cầu gợi ý AI cho ca này.</p>
  const o = run.output as { tumourScore?: number; uncertainty?: number; regionVolumeMl?: number | null; topSlices?: number[] } | null
  return (
    <Card className="flex flex-col gap-1" data-testid="ai-hint">
      <span className="font-label text-label-sm text-secondary-text">{run.modelName ?? 'Không rõ mô hình'} {run.modelVersion ? `v${run.modelVersion}` : ''} • {RUN_STATUS[run.status as ImagingRunStatus] ?? run.status}</span>
      {o && run.status === 'completed' ? (<>
        <span className="font-body text-body-md">Điểm mô hình: <b>{num(o.tumourScore)}</b> • độ bất định: {num(o.uncertainty)}</span>
        <span className="font-body text-body-md">Thể tích vùng mô hình khoanh: {o.regionVolumeMl == null ? '—' : `${num(o.regionVolumeMl, 1)} mL`}</span>
        {o.topSlices?.length ? <span className="font-body text-body-md">Lát nên xem trước (FLAIR): {o.topSlices.join(', ')}</span> : null}
      </>) : <span className="font-body text-body-md">Không có gợi ý để hiển thị.</span>}
      <p className="font-label text-label-sm text-on-urgent-surface" role="note">{s.disclaimer}</p>
    </Card>
  )
}

export default function ReaderStudy() {
  const { studyId = '' } = useParams()
  const q = useSvc(['imaging', 'reader', studyId], () => services.imaging.readerStudy(studyId))
  const [finding, setFinding] = useState<ImagingFinding | ''>('')
  const [agree, setAgree] = useState<ImagingAiAgreement | ''>('')
  const [text, setText] = useState('')
  const [rec, setRec] = useState('')
  const [supersedes, setSupersedes] = useState('')
  const sign = useAct((runId: string | undefined) => services.imaging.sign(studyId, {
    aiRunId: runId, finding: finding as ImagingFinding, aiAgreement: agree as ImagingAiAgreement, reportText: text.trim(),
    ...(rec.trim() ? { recommendation: rec.trim() } : {}), ...(supersedes ? { supersedesId: supersedes } : {}),
  }), { success: 'Đã ký kết quả. Người bệnh sẽ thấy kết quả này.' })
  const fhir = useAct(async (reviewId: string) => {
    const doc = await services.imaging.fhir(reviewId)
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/fhir+json' }))
    const a = document.createElement('a'); a.href = url; a.download = `DiagnosticReport-${reviewId}.json`; a.click(); URL.revokeObjectURL(url)
  })
  return (
    <>
      <SubHeader title="Đọc ca MRI" back="/brain/reader" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(s) => {
          const run = s.aiRuns[0]
          const usedAi = run?.status === 'completed'
          const ready = finding && agree && text.trim().length >= 10 && (usedAi || agree === 'ai_not_used')
          return (<>
            <Card className="flex flex-col gap-1">
              <span className="font-title text-title-md">{s.patient.name}{s.patient.birthYear ? ` • sinh ${s.patient.birthYear}` : ''}</span>
              <span className="font-label text-label-sm text-secondary-text">{s.studyDate ?? 'Không rõ ngày chụp'} • {s.series.length ? s.series.map((x) => `${x.sequence} (${x.slices})`).join(', ') : 'chưa đọc được chuỗi xung'}</span>
              {s.deidSummary && <span className="font-label text-label-sm text-secondary-text">Ảnh gửi AI đã khử định danh ({String(s.deidSummary.profile ?? '')}){s.deidSummary.burnedInTextSuspected ? ' • có thể còn chữ in trên ảnh' : ''}</span>}
            </Card>

            <section className="flex flex-col gap-2" aria-label="Gợi ý AI">
              <h2 className="font-title text-title-md">Gợi ý AI (chỉ để tham khảo)</h2>
              <AiHint s={s} />
            </section>

            <section className="flex flex-col gap-3" aria-label="Ký kết quả">
              <h2 className="font-title text-title-md">Kết quả của bác sĩ</h2>
              <Select label="Nhận định" value={finding} onChange={(e) => setFinding(e.target.value as ImagingFinding)}>
                <option value="">Chọn</option>{Object.entries(FINDING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select label="So với gợi ý AI" value={agree} onChange={(e) => setAgree(e.target.value as ImagingAiAgreement)}>
                <option value="">Chọn</option>{Object.entries(AGREEMENT).filter(([k]) => usedAi || k === 'ai_not_used').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <div className="flex flex-col gap-1.5"><label htmlFor="rpt" className="font-label text-label-lg">Mô tả và kết luận (tối thiểu 10 ký tự)</label>
                <textarea id="rpt" rows={5} value={text} onChange={(e) => setText(e.target.value)} className={area} /></div>
              <div className="flex flex-col gap-1.5"><label htmlFor="rec" className="font-label text-label-lg">Khuyến nghị cho người bệnh (không bắt buộc)</label>
                <textarea id="rec" rows={2} value={rec} onChange={(e) => setRec(e.target.value)} className={area} /></div>
              {s.reviews.length > 0 && (
                <Select label="Đính chính bản đã ký (không bắt buộc)" value={supersedes} onChange={(e) => setSupersedes(e.target.value)}>
                  <option value="">Không — bản mới</option>{s.reviews.map((r) => <option key={r.id} value={r.id}>{new Date(r.signedAt).toLocaleString('vi-VN')} — {FINDING[r.finding]}</option>)}
                </Select>)}
              <Button disabled={!ready || sign.pending} onClick={() => void sign.attempt(usedAi && agree !== 'ai_not_used' ? run?.id : undefined).then((ok) => { if (ok) { setText(''); setRec(''); setSupersedes('') } })}>Ký kết quả</Button>
            </section>

            <section className="flex flex-col gap-2" aria-label="Kết quả đã ký">
              <h2 className="font-title text-title-md">Đã ký</h2>
              {s.reviews.length === 0 ? <p className="font-body text-body-md text-secondary-text">Chưa có.</p> : s.reviews.map((r) => (
                <Card key={r.id} className="flex flex-col gap-1" data-testid="signed-review">
                  <span className="font-title text-title-sm">{FINDING[r.finding]} • {AGREEMENT[r.aiAgreement]}</span>
                  <p className="font-body text-body-md whitespace-pre-line">{r.reportText}</p>
                  <span className="font-label text-label-sm text-secondary-text">{r.reviewerName} • {new Date(r.signedAt).toLocaleString('vi-VN')}{r.supersedesId ? ' • bản đính chính' : ''}</span>
                  <Button variant="outline" icon="download" onClick={() => void fhir.run(r.id)}>Tải FHIR DiagnosticReport</Button>
                </Card>))}
            </section>
          </>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
