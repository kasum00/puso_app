import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input, SegmentedControl } from '@/components/ui/Controls'
import { Section } from '@/components/ui/Card'
import { useAct } from '@/hooks/useSvc'
import { useMemberOptions } from '@/hooks/useAccess'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import type { MemberId } from '@/types/domain'

const schema = z.object({ name: z.string().trim().min(2, 'Vui lòng nhập tên thuốc'), dose: z.string().trim().min(1, 'Vui lòng nhập liều lượng'), slot: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ không hợp lệ (ví dụ 07:30)') })
type F = z.infer<typeof schema>
export default function AddMedication() {
  const nav = useNavigate(); const active = useUi((s) => s.activeMemberId); const [who, setWho] = useState<MemberId>(active); const opts = useMemberOptions('meds'); const [meal, setMeal] = useState('Sau ăn')
  const add = useAct(services.medication.add, { success: 'Đã lưu lịch uống thuốc' })
  const { register, handleSubmit, formState: { errors } } = useForm<F>({ resolver: zodResolver(schema), defaultValues: { name: '', dose: '', slot: '07:30' } })
  return (
    <>
      <SubHeader title="Thêm thuốc mới" back="/medications" />
      <main className="px-page-margin">
        <form noValidate className="flex flex-col gap-4" onSubmit={handleSubmit(async (v) => { if (await add.attempt({ memberId: who, name: v.name, dose: v.dose, slot: v.slot, mealNote: meal })) nav('/medications') })}>
          <Input label="Tên thuốc" placeholder="Ví dụ: Amlodipine" error={errors.name?.message} {...register('name')} />
          <Input label="Liều lượng" placeholder="Ví dụ: 5mg" error={errors.dose?.message} {...register('dose')} />
          <Input label="Giờ nhắc uống" type="time" error={errors.slot?.message} {...register('slot')} />
          <Section title="Thời điểm dùng"><SegmentedControl label="Thời điểm dùng" value={meal} onChange={setMeal} options={[{ id: 'Trước ăn', label: 'Trước ăn' }, { id: 'Sau ăn', label: 'Sau ăn' }, { id: 'Trước ngủ', label: 'Trước ngủ' }]} /></Section>
          <Section title="Áp dụng cho"><SegmentedControl label="Áp dụng cho" value={who} onChange={setWho} options={opts.some((o) => o.id === who) ? opts : [...opts, { id: who, label: '—' }]} /></Section>
          {!opts.some((o) => o.id === who) && <p role="alert" className="font-label text-label-md text-on-attention-surface">Bạn chưa được chia sẻ quyền "Thuốc & lịch uống" của thành viên này.</p>}
          <p className="font-label text-label-sm text-secondary-text">Chỉ nhập thuốc theo chỉ định của bác sĩ. PUSO không tự đề xuất hay thay đổi liều.</p>
          <Button type="submit" full disabled={add.pending}>Lưu lịch uống thuốc</Button>
        </form>
      </main>
    </>
  )
}
