import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Avatar } from '@/components/ui/Avatar'
import { SegmentedControl } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { USER } from '@/constants/seed'

const contacts: Record<string, { name: string; rel: string; phone: string }> = {
  self: { name: 'Nguyễn Văn Minh', rel: 'Bố', phone: '0903 128 456' }, father: { name: 'Nguyễn Minh Anh', rel: 'Con gái', phone: USER.phone }, mother: { name: 'Nguyễn Minh Anh', rel: 'Con gái', phone: USER.phone },
}
const meds: Record<string, string> = { self: 'Không ghi nhận', father: 'Amlodipine 5mg (1 viên/ngày buổi sáng), Atorvastatin 10mg (1 viên tối)', mother: 'Không ghi nhận' }
export default function MedicalCard() {
  const [id, setId] = useState('self'); const m = useSvc(['member', id], () => services.family.getMember(id)); const p = useSvc(['profile', id], () => services.user.getProfile(id)); const c = contacts[id]
  const blood = id === 'self' ? USER.bloodType : 'O+'
  const sex = id === 'father' ? 'Nam' : 'Nữ'
  return (
    <>
      <SubHeader title="Thẻ y tế khẩn cấp" back="/emergency" />
      <main className="px-page-margin flex flex-col gap-section">
        <SegmentedControl label="Thẻ của" value={id} onChange={setId} options={[{ id: 'self', label: 'Của tôi' }, { id: 'father', label: 'Bố' }, { id: 'mother', label: 'Mẹ' }]} />
        <span className="self-start px-3 py-1 rounded-full bg-urgent-surface text-on-urgent-surface font-label text-label-md">Thông tin cấp cứu</span>
        <QueryBoundary q={m}>{(mem) => (
          <article className="bg-card-surface border border-border-subtle rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3"><Avatar name={mem.fullName} src={mem.avatarUrl} size={56} /><div><h2 className="font-title text-title-lg">{mem.fullName}</h2><p className="font-label text-label-md text-secondary-text">{mem.age} tuổi • {sex} • Nhóm máu {blood}</p></div></div>
            {[{ k: 'Tình trạng sức khỏe & Bệnh nền', v: p.data?.conditions.length ? p.data.conditions.join(', ') + ' (đang kiểm soát)' : 'Chưa ghi nhận bệnh nền' }, { k: 'Thuốc đang sử dụng', v: meds[id] }, { k: 'Dị ứng thuốc / Thực phẩm', v: p.data?.allergies.length ? p.data.allergies.join(', ') : 'Không ghi nhận dị ứng' }].map((r) => <div key={r.k}><p className="font-label text-label-sm text-secondary-text">{r.k}</p><p className="font-body text-body-md">{r.v}</p></div>)}
            <div className="pt-3 border-t border-border-subtle flex items-center justify-between"><div><p className="font-label text-label-sm text-secondary-text">Người thân liên hệ</p><p className="font-title text-title-md">{c.name} ({c.rel})</p><p className="font-label text-label-md text-primary-dark tabular-nums">{c.phone}</p></div>
              <a href={`tel:${c.phone.replace(/\s/g, '')}`} aria-label={`Gọi ${c.name}`} className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-full bg-primary-deep-teal text-white"><Icon name="call" className="text-[22px]" /></a></div>
          </article>)}</QueryBoundary>
        <p className="font-label text-label-sm text-secondary-text">Thông tin do người dùng/gia đình cung cấp trong bản demo, chưa được cơ sở y tế xác minh.</p>
      </main>
    </>
  )
}
