import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { useAct } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { cn } from '@/utils/format'

const rel = ['Bố / Mẹ', 'Vợ / Chồng', 'Anh / Chị / Em', 'Người chăm sóc']
export default function AddMember() {
  const nav = useNavigate(); const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [relation, setRelation] = useState(rel[0]); const [err, setErr] = useState<{ name?: string; phone?: string }>({})
  const invite = useAct(services.family.invite)
  const submit = async () => {
    const e: typeof err = {}
    if (apiMode !== 'http' && name.trim().length < 2) e.name = 'Vui lòng nhập họ và tên người thân'
    if (!/^(0|\+84)[\s]?\d{3}[\s]?\d{3}[\s]?\d{3,4}$/.test(phone.trim())) e.phone = 'Số điện thoại chưa đúng. Ví dụ: 0912 345 678'
    setErr(e); if (Object.keys(e).length) return
    if (await invite.attempt({ name, relation, contact: phone })) nav(apiMode === 'http' ? '/family/invite' : `/family/invite?name=${encodeURIComponent(name)}`)
  }
  return (
    <>
      <SubHeader title="Thêm người thân" back="/family" />
      <main className="px-page-margin flex flex-col gap-section">
        <p className="font-body text-body-md text-secondary-text">Kết nối để cùng quan tâm sức khỏe mỗi ngày. Người thân sẽ chủ động chọn những chỉ số họ muốn chia sẻ.</p>
        {apiMode !== 'http' && <Input label="Họ và tên người thân" value={name} onChange={(e) => setName(e.target.value)} error={err.name} placeholder="Nguyễn Văn Hùng" />}
        <fieldset className="flex flex-col gap-2"><legend className="font-label text-label-lg mb-1">Mối quan hệ</legend>
          <div className="flex flex-wrap gap-2">{rel.map((r) => <button key={r} type="button" aria-pressed={relation === r} onClick={() => setRelation(r)} className={cn('min-h-[48px] px-4 rounded-full border font-label text-label-lg', relation === r ? 'bg-soft-mint border-primary-deep-teal text-primary-dark' : 'bg-card-surface border-border-subtle')}>{r}</button>)}</div></fieldset>
        <Input label="Số điện thoại nhận lời mời" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={err.phone} placeholder="0912 345 678" />
        <div className="bg-soft-mint rounded-lg p-3 flex gap-2"><Icon name="verified_user" className="text-primary-deep-teal text-[1.375rem]" /><p className="font-label text-label-md text-on-soft-mint">Kết nối chỉ có hiệu lực sau khi người thân xác nhận đồng ý trên ứng dụng PUSO của họ. {apiMode === 'http' ? 'PUSO chưa gửi tin nhắn SMS: người thân sẽ thấy lời mời khi đăng nhập PUSO bằng số điện thoại này.' : '(Mô phỏng — không gửi SMS thật.)'}</p></div>
        <Button full disabled={invite.pending} onClick={() => void submit()}>Gửi lời mời kết nối</Button>
      </main>
    </>
  )
}
