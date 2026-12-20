/**
 * R3 — Đọc chỉ số từ một hồ sơ đã tải lên (Phase 39).
 * Mô hình đọc ảnh chạy trên máy chủ của PUSO (không gửi ra dịch vụ bên ngoài). Kết quả chỉ là ĐỀ XUẤT:
 * không có gì vào hồ sơ nguy cơ cho tới khi người dùng chọn, sửa nếu cần và bấm xác nhận.
 */
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Checkbox, Input, Select } from '@/components/ui/Controls'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { ConsentControl } from '@/components/health/ConsentControl'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { ApiError } from '@/services/http/client'
import type { DocumentReadingInfo, ReadingConfirmItem, ReadingProposal } from '@/types/domain'
import { YESNO_VALUES, toCanonical, varByCode } from '../catalog'
import { OPTION_LABEL } from '../labels'

const CONFIDENCE: Record<ReadingProposal['confidence'], string> = { high: 'Đọc rõ', medium: 'Cần kiểm tra', low: 'Không chắc — kiểm tra kỹ' }
const FAILURE: Record<string, string> = {
  unreadable: 'Không đọc được nội dung tệp. Hãy chụp lại rõ hơn, đủ sáng, không bị nghiêng.',
  timeout: 'Máy chủ đọc quá lâu. Hãy thử lại sau.',
  engine_error: 'Bộ đọc đang gặp lỗi. Hãy thử lại sau hoặc nhập tay.',
  consent_withdrawn: 'Bạn đã rút đồng thuận đọc giấy tờ nên kết quả không được lưu.',
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
interface Pick { on: boolean; valueNum: string; valueCode: string; unit: string; observedOn: string }

function ProposalRow({ p, pick, setPick, error }: { p: ReadingProposal; pick: Pick; setPick: (x: Pick) => void; error?: string }) {
  const v = varByCode(p.varCode)
  if (!v) return null
  const num = v.input?.kind === 'num' ? v.input : null
  const opts = v.input?.kind === 'yesno' ? YESNO_VALUES : v.input?.kind === 'code' ? v.input.options : []
  return (
    <Card className="flex flex-col gap-2" data-testid={`proposal-${p.varCode}`}>
      <Checkbox checked={pick.on} onChange={(on) => setPick({ ...pick, on })} label={<><span className="font-title text-title-md">{v.no}. {v.label}</span><br /><span className="font-label text-label-sm text-secondary-text">{CONFIDENCE[p.confidence]}{p.evidence ? ` • Trên giấy: “${p.evidence}”` : ''}</span></>} />
      {pick.on && (num ? (
        <div className="grid grid-cols-2 gap-2">
          <Input label="Giá trị" inputMode="decimal" value={pick.valueNum} error={error} onChange={(e) => setPick({ ...pick, valueNum: e.target.value })} />
          {num.altUnits ? <Select label="Đơn vị" value={pick.unit} onChange={(e) => setPick({ ...pick, unit: e.target.value })}>{[num.unit, ...Object.keys(num.altUnits)].map((u) => <option key={u} value={u}>{u}</option>)}</Select> : <Input label="Đơn vị" value={num.unit} readOnly />}
          <Input label="Ngày xét nghiệm/đo" type="date" max={today()} value={pick.observedOn} error={!pick.observedOn ? 'Nhập ngày ghi trên giấy.' : undefined} onChange={(e) => setPick({ ...pick, observedOn: e.target.value })} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Select label="Giá trị" value={pick.valueCode} onChange={(e) => setPick({ ...pick, valueCode: e.target.value })}>{opts.map((c) => <option key={c} value={c}>{OPTION_LABEL[c] ?? c}</option>)}</Select>
          <Input label="Ngày ghi trên giấy" type="date" max={today()} value={pick.observedOn} error={!pick.observedOn ? 'Nhập ngày ghi trên giấy.' : undefined} onChange={(e) => setPick({ ...pick, observedOn: e.target.value })} />
        </div>
      ))}
    </Card>
  )
}

function Review({ r, onDone }: { r: DocumentReadingInfo; onDone: () => void }) {
  const [picks, setPicks] = useState<Record<string, Pick>>(() => Object.fromEntries(r.proposals.map((p) => [p.id, {
    on: p.confidence !== 'low', valueNum: p.valueNum === null ? '' : String(p.valueNum), valueCode: p.valueCode ?? '', unit: p.unit ?? '', observedOn: p.observedOn ?? '',
  }])))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const confirm = useAct(services.riskProfile.confirmReading, { success: 'Đã lưu các chỉ số bạn xác nhận vào hồ sơ nguy cơ' })
  const discard = useAct(services.riskProfile.discardReading, { success: 'Đã bỏ kết quả đọc' })
  const chosen = r.proposals.filter((p) => picks[p.id]?.on)

  const submit = async () => {
    const items: ReadingConfirmItem[] = []; const errs: Record<string, string> = {}
    for (const p of chosen) {
      const k = picks[p.id]; const v = varByCode(p.varCode); if (!k || !v || !k.observedOn) { errs[p.id] = 'Thiếu ngày.'; continue }
      if (v.input?.kind === 'num') {
        const n = Number(k.valueNum.replace(',', '.')); const unit = k.unit && k.unit !== v.input.unit ? k.unit : undefined
        const c = toCanonical(v.code, n, unit)
        if (!k.valueNum.trim() || !c.ok) { errs[p.id] = 'Giá trị hoặc đơn vị không hợp lệ.'; continue }
        items.push({ proposalId: p.id, varCode: p.varCode, valueNum: n, ...(unit ? { unit } : {}), observedOn: k.observedOn })
      } else items.push({ proposalId: p.id, varCode: p.varCode, valueCode: k.valueCode, observedOn: k.observedOn })
    }
    setErrors(errs)
    if (Object.keys(errs).length || !items.length) return
    if (await confirm.attempt(r.id, items)) onDone()
  }
  if (!r.proposals.length) return (
    <Card className="flex flex-col gap-3"><p className="font-body text-body-md text-pretty">Không tìm thấy chỉ số nào trong danh sách hồ sơ nguy cơ trên giấy tờ này.</p>
      <Button variant="soft" onClick={async () => { if (await discard.attempt(r.id)) onDone() }}>Đóng</Button></Card>
  )
  return (<>
    <p className="font-body text-body-md text-secondary-text text-pretty">Kiểm tra từng chỉ số với giấy tờ gốc. Bỏ chọn mục đọc sai, sửa số, đơn vị hoặc ngày nếu cần. Chỉ những mục bạn chọn mới được lưu.</p>
    {r.proposals.map((p) => <ProposalRow key={p.id} p={p} pick={picks[p.id]!} error={errors[p.id]} setPick={(x) => setPicks((s) => ({ ...s, [p.id]: x }))} />)}
    {r.droppedCount > 0 && <p className="font-label text-label-sm text-secondary-text">{r.droppedCount} kết quả không hợp lệ đã bị loại và không hiển thị.</p>}
    <Button full disabled={confirm.pending || !chosen.length} onClick={submit}>Lưu {chosen.length} chỉ số đã chọn</Button>
    <Button full variant="ghost" disabled={discard.pending} onClick={async () => { if (await discard.attempt(r.id)) onDone() }}>Bỏ toàn bộ kết quả</Button>
    {r.model && <p className="font-label text-label-sm text-secondary-text">Bộ đọc: {r.model.name} {r.model.version} • chạy trên máy chủ PUSO.</p>}
  </>)
}

export default function DocumentReview() {
  const { recordId = '' } = useParams(); const nav = useNavigate()
  const consent = useSvc(['reading-consent'], () => services.riskProfile.readingConsentGranted())
  const [agree, setAgree] = useState(false)
  const [readingId, setReadingId] = useState<string | null>(null)
  const [startError, setStartError] = useState('')
  const grant = useAct(services.riskProfile.grantReadingConsent)
  const reading = useQuery({
    queryKey: ['reading', readingId], queryFn: () => services.riskProfile.reading(readingId ?? ''), enabled: !!readingId, retry: false,
    refetchInterval: (q) => (q.state.data && ['queued', 'processing'].includes(q.state.data.status) ? 3000 : false),
  })
  const start = async () => {
    setStartError('')
    try { const r = await services.riskProfile.startReading(recordId); setReadingId(r.id) }
    catch (e) {
      const c = e instanceof ApiError ? e.code : ''
      setStartError(c === 'FILE_NOT_READY' ? 'Tệp đang được quét an toàn, hãy thử lại sau ít phút.' : c === 'FILE_BLOCKED' ? 'Tệp bị chặn vì không an toàn.' : c === 'UNSUPPORTED_MEDIA_TYPE' ? 'Chỉ đọc được ảnh (JPG, PNG) hoặc PDF.' : c === 'FILE_NOT_UPLOADED' ? 'Hồ sơ này chưa có tệp đính kèm.' : (e as Error).message)
    }
  }
  useEffect(() => { if (consent.data && !readingId && !startError) void start() }, [consent.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => nav('/profile/risk-profile')
  const r = reading.data

  return (
    <>
      <SubHeader title="Đọc chỉ số từ giấy tờ" back={`/records/${recordId}`} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={consent}>{(granted) => {
          if (!granted) return (
            <Card className="flex flex-col gap-3">
              <p className="font-body text-body-md text-pretty">PUSO có thể đọc ảnh hoặc PDF kết quả khám để đề xuất các chỉ số cho hồ sơ nguy cơ dài hạn. Việc đọc chạy trên máy chủ của PUSO, không gửi tệp tới dịch vụ AI bên ngoài. Bạn duyệt từng chỉ số trước khi lưu; kết quả chưa duyệt bị xóa khi bạn bỏ hoặc rút đồng thuận.</p>
              <ConsentControl variant="checkbox" label="Đồng ý cho PUSO đọc giấy tờ y tế của tôi" description="Có thể rút lại bất cứ lúc nào trong Quyền riêng tư." checked={agree} onChange={setAgree} />
              <Button full disabled={!agree || grant.pending} onClick={async () => { if (await grant.attempt()) void consent.refetch() }}>Tiếp tục</Button>
            </Card>
          )
          if (startError) return <ErrorState message={startError} />
          if (!r || r.status === 'queued' || r.status === 'processing') return <Card><p role="status" className="font-body text-body-md">Đang đọc giấy tờ… Có thể mất một đến hai phút. Bạn có thể rời màn hình này, kết quả vẫn được giữ.</p></Card>
          if (r.status === 'not_available') return <ErrorState message="Máy chủ hiện chưa bật bộ đọc giấy tờ. Bạn có thể nhập tay trong Hồ sơ nguy cơ dài hạn." />
          if (r.status === 'failed') return <ErrorState message={FAILURE[r.failureReason ?? ''] ?? 'Không đọc được giấy tờ này.'} />
          if (r.status === 'confirmed' || r.status === 'discarded') return <Card><p className="font-body text-body-md">Lần đọc này đã đóng.</p></Card>
          return <Review r={r} onDone={done} />
        }}</QueryBoundary>
        {reading.isError && <ErrorState message={(reading.error as Error).message} />}
      </main>
    </>
  )
}
