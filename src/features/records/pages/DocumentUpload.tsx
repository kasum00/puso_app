import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Input, SegmentedControl } from '@/components/ui/Controls'
import { Section } from '@/components/ui/Card'
import { useAct } from '@/hooks/useSvc'
import { useMemberOptions } from '@/hooks/useAccess'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'
import type { MemberId } from '@/types/domain'

const kinds = [['biotech', 'Xét nghiệm'], ['prescriptions', 'Đơn thuốc'], ['radiology', 'Chẩn đoán ảnh'], ['description', 'Giấy ra viện']] as const
export default function DocumentUpload() {
  const nav = useNavigate(); const active = useUi((s) => s.activeMemberId); const [kind, setKind] = useState('Xét nghiệm'); const [title, setTitle] = useState(''); const [who, setWho] = useState<MemberId>(active); const opts = useMemberOptions('records'); const [err, setErr] = useState('')
  const up = useAct(services.record.upload, { success: 'Đã lưu tài liệu (mô phỏng, chưa xác minh)' })
  return (
    <>
      <SubHeader title="Tải lên tài liệu y tế" back="/records" />
      <main className="px-page-margin flex flex-col gap-section">
        <Section title="Loại tài liệu"><div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Loại tài liệu">{kinds.map(([i, l]) => <button key={l} type="button" role="radio" aria-checked={kind === l} onClick={() => setKind(l)} className={cn('min-h-[64px] rounded-lg border flex items-center gap-2 px-4 font-title text-title-md', kind === l ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}><Icon name={i} />{l}</button>)}</div></Section>
        <div className="border-2 border-dashed border-border-subtle rounded-xl p-6 flex flex-col items-center text-center gap-1 bg-card-surface"><Icon name="add_a_photo" className="text-primary-deep-teal text-[36px]" /><p className="font-title text-title-md">Chụp ảnh phiếu khám hoặc chọn tệp PDF</p><p className="font-label text-label-sm text-secondary-text">Hỗ trợ JPG, PNG, PDF tối đa 15 MB. Bản prototype không tải tệp thật; chỉ lưu tên tài liệu.</p></div>
        <Input label="Tên tài liệu" value={title} onChange={(e) => { setTitle(e.target.value); setErr('') }} error={err} placeholder={`Ví dụ: ${kind} tháng 11`} />
        <Section title="Hồ sơ của"><SegmentedControl label="Hồ sơ của" value={who} onChange={setWho} options={opts.some((o) => o.id === who) ? opts : [...opts, { id: who, label: '—' }]} /></Section>
        {!opts.some((o) => o.id === who) && <p role="alert" className="font-label text-label-md text-on-attention-surface">Bạn chưa được chia sẻ quyền "Hồ sơ bệnh án" của thành viên này.</p>}
        <Button full disabled={up.pending} onClick={async () => { if (!title.trim()) { setErr('Vui lòng nhập tên tài liệu.'); return } if (await up.attempt(who, title.trim())) nav('/records') }}>Lưu vào hồ sơ y tế</Button>
      </main>
    </>
  )
}
