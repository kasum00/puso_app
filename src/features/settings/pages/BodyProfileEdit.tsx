import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { OnboardingShell } from '@/features/onboarding/OnboardingShell'
import { Button } from '@/components/ui/Button'
import { Input, Select, SegmentedControl } from '@/components/ui/Controls'
import { SkeletonList } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'

const schema = z.object({
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vui lòng nhập ngày sinh').refine((v) => v >= '1900-01-01' && v <= new Date().toISOString().slice(0, 10), 'Ngày sinh chưa hợp lệ'),
  height: z.coerce.number({ message: 'Vui lòng nhập chiều cao' }).min(100, 'Chiều cao từ 100 đến 230 cm').max(230, 'Chiều cao từ 100 đến 230 cm'),
  weight: z.coerce.number({ message: 'Vui lòng nhập cân nặng' }).min(25, 'Cân nặng từ 25 đến 250 kg').max(250, 'Cân nặng từ 25 đến 250 kg'),
  blood: z.string(),
})
type In = z.input<typeof schema>; type Out = z.output<typeof schema>

/**
 * "Thông tin cá nhân" trong tab Cá nhân. Khác màn onboarding: đọc giá trị hiện có, lưu thẳng rồi quay về /profile,
 * không có "Bước x/5", không chạy lại luồng đăng ký và không ghi đè đồng thuận.
 */
export default function BodyProfileEdit() {
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useUi((s) => s.showToast)
  const body = useSvc(['body-profile'], () => services.user.getBody())
  const [sex, setSex] = useState<'Nữ' | 'Nam'>('Nữ'); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const { register, handleSubmit, reset, formState: { errors } } = useForm<In, unknown, Out>({ resolver: zodResolver(schema), defaultValues: { birthDate: '', height: '', weight: '', blood: 'Chưa rõ' } })
  useEffect(() => { if (body.data) { reset({ birthDate: body.data.birthDate, height: body.data.height, weight: body.data.weight, blood: body.data.blood }); setSex(body.data.sex) } }, [body.data, reset])
  const save = handleSubmit(async (v) => {
    setBusy(true); setErr('')
    try {
      await services.user.saveBody({ sex, birthDate: v.birthDate, height: String(v.height), weight: String(v.weight), blood: v.blood })
      await qc.invalidateQueries(); toast('Đã cập nhật thông tin cá nhân', 'success'); nav('/profile', { replace: true })
    } catch (e) { setErr((e as Error).message || 'Không lưu được. Hãy thử lại.') } finally { setBusy(false) }
  })
  return (
    <OnboardingShell title="Thông tin cá nhân" back="/profile" heading="Chỉ số cơ thể của bạn" lead="Giúp PUSO tính toán chính xác ngưỡng huyết áp và nhịp tim cá nhân.">
      {body.isLoading ? <SkeletonList /> : body.isError ? (
        <div className="flex flex-col gap-3"><p role="alert" className="font-label text-label-md text-on-urgent-surface">{(body.error as Error).message || 'Không tải được thông tin.'}</p><Button variant="soft" full onClick={() => void body.refetch()}>Thử lại</Button></div>
      ) : (
        <form noValidate className="flex flex-col gap-4" onSubmit={save}>
          <div className="flex flex-col gap-1.5"><span className="font-label text-label-lg">Giới tính sinh học</span>
            <SegmentedControl label="Giới tính sinh học" value={sex} onChange={setSex} options={[{ id: 'Nữ', label: 'Nữ' }, { id: 'Nam', label: 'Nam' }]} /></div>
          <Input label="Ngày sinh" type="date" error={errors.birthDate?.message} {...register('birthDate')} />
          <Input label="Chiều cao (cm)" inputMode="numeric" error={errors.height?.message} {...register('height')} />
          <Input label="Cân nặng (kg)" inputMode="decimal" error={errors.weight?.message} {...register('weight')} />
          <Select label="Nhóm máu (nếu biết)" {...register('blood')}>{['O (Rh+)', 'A (Rh+)', 'B (Rh+)', 'AB (Rh+)', 'Chưa rõ'].map((b) => <option key={b} value={b}>{b === 'Chưa rõ' ? b : `Nhóm ${b}`}</option>)}</Select>
          {err && <p role="alert" className="font-label text-label-md text-on-urgent-surface">{err}</p>}
          <Button type="submit" full disabled={busy}>Lưu thay đổi</Button>
        </form>
      )}
    </OnboardingShell>
  )
}
