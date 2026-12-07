import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { OnboardingShell } from '../OnboardingShell'
import { Button } from '@/components/ui/Button'
import { Input, Select, SegmentedControl } from '@/components/ui/Controls'
import { useOnboarding } from '@/stores/onboarding'

const schema = z.object({
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vui lòng nhập ngày sinh').refine((v) => v >= '1900-01-01' && v <= new Date().toISOString().slice(0, 10), 'Ngày sinh chưa hợp lệ'),
  height: z.coerce.number({ message: 'Vui lòng nhập chiều cao' }).min(100, 'Chiều cao từ 100 đến 230 cm').max(230, 'Chiều cao từ 100 đến 230 cm'),
  weight: z.coerce.number({ message: 'Vui lòng nhập cân nặng' }).min(25, 'Cân nặng từ 25 đến 250 kg').max(250, 'Cân nặng từ 25 đến 250 kg'),
  blood: z.string(),
})
type In = z.input<typeof schema>; type Out = z.output<typeof schema>
export default function HealthProfileSetup() {
  const nav = useNavigate(); const d = useOnboarding()
  const { register, handleSubmit, formState: { errors } } = useForm<In, unknown, Out>({ resolver: zodResolver(schema), defaultValues: { birthDate: d.birthDate, height: d.height, weight: d.weight, blood: d.blood } })
  return (
    <OnboardingShell title="Hồ sơ sức khỏe" step={4} back="/onboarding/role" heading="Chỉ số cơ thể của bạn" lead="Giúp PUSO tính toán chính xác ngưỡng huyết áp và nhịp tim cá nhân.">
      <form noValidate className="flex flex-col gap-4" onSubmit={handleSubmit((v) => { d.set({ birthDate: v.birthDate, height: String(v.height), weight: String(v.weight), blood: v.blood }); nav('/onboarding/history') })}>
        <div className="flex flex-col gap-1.5"><span className="font-label text-label-lg">Giới tính sinh học</span>
          <SegmentedControl label="Giới tính sinh học" value={d.sex} onChange={(sex) => d.set({ sex })} options={[{ id: 'Nữ', label: 'Nữ' }, { id: 'Nam', label: 'Nam' }]} /></div>
        <Input label="Ngày sinh" type="date" error={errors.birthDate?.message} {...register('birthDate')} />
        <Input label="Chiều cao (cm)" inputMode="numeric" error={errors.height?.message} {...register('height')} />
        <Input label="Cân nặng (kg)" inputMode="decimal" error={errors.weight?.message} {...register('weight')} />
        <Select label="Nhóm máu (nếu biết)" {...register('blood')}>{['O (Rh+)', 'A (Rh+)', 'B (Rh+)', 'AB (Rh+)', 'Chưa rõ'].map((b) => <option key={b} value={b}>{b === 'Chưa rõ' ? b : `Nhóm ${b}`}</option>)}</Select>
        <Button type="submit" full>Tiếp tục</Button>
      </form>
    </OnboardingShell>
  )
}
