import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { originLabel, scanLabel } from './HealthRecords'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ApiError } from '@/services/http/client'
import type { HealthRecord } from '@/types/domain'

function FileBox({ r }: { r: HealthRecord }) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  if (!r.scanStatus) return null
  const open = async () => {
    setBusy(true); setMsg('')
    try { const l = await services.record.fileLink(r.id); window.open(l.url, '_blank', 'noopener'); setMsg(`Liên kết có hiệu lực ${l.expiresLabel}.`) }
    catch (e) { const c = e instanceof ApiError ? e.code : ''; setMsg(c === 'FILE_NOT_READY' ? 'Tệp đang được quét, hãy thử lại sau.' : c === 'FILE_BLOCKED' ? 'Tệp bị chặn vì không an toàn, không thể tải xuống.' : c === 'STORAGE_UNAVAILABLE' ? 'Kho lưu trữ tạm thời không khả dụng.' : (e as Error).message) } finally { setBusy(false) }
  }
  return <Section title="Tệp đính kèm"><p data-testid="scan-status" className="font-body text-body-md">{scanLabel[r.scanStatus]}</p><Button variant="soft" disabled={busy || r.scanStatus === 'infected'} onClick={open}>Tải xuống</Button>{msg && <p role="status" className="font-label text-label-md text-secondary-text">{msg}</p>}</Section>
}

export default function RecordDetail() {
  const { recordId = '' } = useParams()
  // Chỉ tải đúng một hồ sơ; service kiểm tra quyền "records" của chủ hồ sơ (không tải hồ sơ của người khác).
  const q = useSvc(['record', recordId], () => services.record.get(recordId))
  return (
    <>
      <SubHeader title="Chi tiết hồ sơ" back="/records" right={<LinkButton to="/reports/share" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(r) => {
          if (!r) return <ErrorState message="Không tìm thấy hồ sơ." />
          return (<>
            <Card className="flex flex-col gap-1"><span className="self-start px-2 py-0.5 rounded-full bg-soft-mint font-label text-label-sm">{originLabel[r.origin]}</span><p className="font-label text-label-md text-secondary-text tabular-nums">{r.dateLabel}</p><h2 className="font-title text-title-lg">{r.title}</h2><p className="font-label text-label-md text-secondary-text">{r.provider}</p></Card>
            <FileBox r={r} />
            {r.scanStatus === 'clean' && r.origin !== 'verified_record' && (
              <Section title="Đưa chỉ số vào hồ sơ nguy cơ">
                <p className="font-body text-body-md text-secondary-text text-pretty">PUSO đọc tệp này trên máy chủ của PUSO và đề xuất các chỉ số (đường huyết, HbA1c, mỡ máu, huyết áp…). Bạn duyệt từng chỉ số trước khi lưu.</p>
                <LinkButton to={`/records/${r.id}/read`} variant="soft" icon="insights">Đọc chỉ số tự động</LinkButton>
              </Section>
            )}
            {r.kind === 'imaging' && r.memberId === 'self' && (
              <Section title="PUSO Brain — MRI não">
                <p className="font-body text-body-md text-secondary-text text-pretty">Nếu đây là ảnh MRI sọ não dạng DICOM (.zip), bạn có thể tạo ca và chia sẻ cho bác sĩ đọc ảnh của một cơ sở y tế. Gợi ý AI chỉ dành cho bác sĩ.</p>
                <LinkButton to="/brain" variant="soft" icon="neurology">Mở PUSO Brain</LinkButton>
              </Section>
            )}
            {(r.summary || !r.scanStatus) && <Section title="Kết luận & Chỉ số chính"><p className="font-body text-body-md text-secondary-text text-pretty">{r.summary || '—'}</p></Section>}
            {r.origin !== 'verified_record' && <p className="font-label text-label-sm text-secondary-text bg-missing-surface rounded-md p-3">Tài liệu này do người dùng cung cấp và chưa được cơ sở y tế xác minh.</p>}
          </>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
