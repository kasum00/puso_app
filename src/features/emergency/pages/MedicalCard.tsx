import { useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Avatar } from '@/components/ui/Avatar'
import { SegmentedControl } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'

/** Thẻ y tế khẩn cấp. Thẻ của người thân chỉ hiển thị khi người đó cấp quyền "SOS & thẻ y tế khẩn cấp" (service kiểm tra). */
export default function MedicalCard() {
  const [sp, setSp] = useSearchParams(); const members = useSvc(['members'], () => services.family.listMembers())
  const ids = (members.data ?? []).map((m) => m.id); const raw = sp.get('member') ?? 'self'
  const id = ids.length && !ids.includes(raw) ? 'self' : raw
  const card = useSvc(['medicalCard', id], () => services.emergency.getMedicalCard(id))
  const avatar = members.data?.find((m) => m.id === id)?.avatarUrl
  const options = (members.data ?? []).map((m) => ({ id: m.id, label: m.id === 'self' ? 'Của tôi' : m.relationLabel }))
  return (
    <>
      <SubHeader title="Thẻ y tế khẩn cấp" back="/emergency" />
      <main className="px-page-margin flex flex-col gap-section">
        {options.length > 1 && <SegmentedControl label="Thẻ của" value={id} onChange={(v) => setSp({ member: v }, { replace: true })} options={options} />}
        <span className="self-start px-3 py-1 rounded-full bg-urgent-surface text-on-urgent-surface font-label text-label-md">Thông tin cấp cứu</span>
        <QueryBoundary q={card}>{(c) => (
          <article className="bg-card-surface border border-border-subtle rounded-xl p-5 flex flex-col gap-4" aria-label={`Thẻ y tế của ${c.fullName}`}>
            <div className="flex items-center gap-3"><Avatar name={c.fullName} src={avatar} size={56} /><div className="min-w-0"><h2 className="font-title text-title-lg">{c.fullName}</h2><p className="font-label text-label-md text-secondary-text">{c.age} tuổi • {c.sex} • Nhóm máu {c.bloodType}</p></div></div>
            {[{ k: 'Tình trạng sức khỏe & Bệnh nền', v: c.conditions.length ? c.conditions.join(', ') : 'Chưa ghi nhận bệnh nền' },
              { k: 'Thuốc đang sử dụng', v: c.medications.length ? c.medications.join('; ') : 'Chưa ghi nhận thuốc đang dùng' },
              { k: 'Dị ứng thuốc / Thực phẩm', v: c.allergies.length ? c.allergies.join(', ') : 'Chưa ghi nhận dị ứng' }].map((r) => <div key={r.k}><p className="font-label text-label-sm text-secondary-text">{r.k}</p><p className="font-body text-body-md break-words">{r.v}</p></div>)}
            {c.contact ? (
              <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-3"><div className="min-w-0"><p className="font-label text-label-sm text-secondary-text">Người thân liên hệ</p><p className="font-title text-title-md">{c.contact.name} ({c.contact.relation})</p><p className="font-label text-label-md text-primary-dark tabular-nums">{c.contact.phone}</p></div>
                <a href={`tel:${c.contact.phone.replace(/\s/g, '')}`} aria-label={`Gọi ${c.contact.name}`} className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-full bg-primary-deep-teal text-white shrink-0"><Icon name="call" className="text-[1.375rem]" /></a></div>
            ) : <p className="pt-3 border-t border-border-subtle font-label text-label-md text-secondary-text">Chưa có người liên hệ khẩn cấp.</p>}
          </article>)}</QueryBoundary>
        <p className="font-label text-label-sm text-secondary-text">Thông tin do người dùng/gia đình cung cấp trong bản demo, chưa được cơ sở y tế xác minh. "Chưa ghi nhận" nghĩa là chưa có dữ liệu, không có nghĩa là không có bệnh.</p>
      </main>
    </>
  )
}
