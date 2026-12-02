import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input, SegmentedControl } from '@/components/ui/Controls'
import { EmptyState } from '@/components/ui/States'
import { useAct } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'
import { manualBpSchema } from '@/utils/validation'

type In = z.input<typeof manualBpSchema>; type Out = z.output<typeof manualBpSchema>
const types = [{ id: 'bp', label: 'Huyết áp' }, { id: 'glucose', label: 'Đường huyết' }, { id: 'weight', label: 'Cân nặng' }, { id: 'temp', label: 'Nhiệt độ' }]
export default function ManualEntry() {
  const nav = useNavigate(); const id = useUi((s) => s.activeMemberId); const [type, setType] = useState('bp')
  const add = useAct(services.health.addManualMeasurement, { success: 'Đã lưu chỉ số (nhập tay, chưa xác minh)' })
  const { register, handleSubmit, formState: { errors } } = useForm<In, unknown, Out>({ resolver: zodResolver(manualBpSchema), defaultValues: { sys: '120', dia: '78', pulse: '68' } })
  return (
    <>
      <SubHeader title="Nhập chỉ số thủ công" back="/health" />
      <main className="px-page-margin flex flex-col gap-section">
        <SegmentedControl label="Loại chỉ số" value={type} onChange={setType} options={types} className="[&_button]:px-1 [&_button]:text-label-md" />
        {type !== 'bp' ? <EmptyState icon="construction" title="Chưa hỗ trợ trong bản prototype" body="Hiện chỉ hỗ trợ nhập huyết áp thủ công." /> : (
          <form noValidate className="flex flex-col gap-4" onSubmit={handleSubmit(async (v) => { await add.run(id, v.sys, v.dia, typeof v.pulse === 'number' ? v.pulse : undefined); nav('/health/vitals/bloodPressure') })}>
            <Input label="Tâm thu (mmHg)" inputMode="numeric" error={errors.sys?.message} {...register('sys')} />
            <Input label="Tâm trương (mmHg)" inputMode="numeric" error={errors.dia?.message} {...register('dia')} />
            <Input label="Nhịp tim đi kèm (bpm)" inputMode="numeric" error={errors.pulse?.message as string | undefined} {...register('pulse')} />
            <div className="bg-missing-surface rounded-md p-3"><p className="font-label text-label-sm text-secondary-text">Nguồn dữ liệu</p><p className="font-label text-label-lg text-on-missing-surface">Người dùng tự nhập — chưa được xác minh</p></div>
            <Button type="submit" full disabled={add.pending}>Lưu chỉ số đo</Button>
          </form>)}
      </main>
    </>
  )
}
