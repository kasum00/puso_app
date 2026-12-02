import { useNavigate } from 'react-router-dom'
import { OnboardingShell } from '../OnboardingShell'
import { Button } from '@/components/ui/Button'
import { useOnboarding } from '@/stores/onboarding'
import { cn } from '@/utils/format'

const items = ['Tăng huyết áp', 'Đái tháo đường', 'Rối loạn nhịp tim', 'Mỡ máu cao', 'Tiền sử đột quỵ']
const NONE = 'Không có bệnh lý nền'
export default function MedicalHistory() {
  const nav = useNavigate(); const { conditions, note, set } = useOnboarding()
  const toggle = (c: string) => {
    if (c === NONE) return set({ conditions: conditions.includes(NONE) ? [] : [NONE] })
    const base = conditions.filter((x) => x !== NONE); set({ conditions: base.includes(c) ? base.filter((x) => x !== c) : [...base, c] })
  }
  return (
    <OnboardingShell title="Tiền sử bệnh lý" step={5} back="/onboarding/profile" heading="Thông tin y tế nền" lead="Chọn các tình trạng sức khỏe bạn từng được chẩn đoán (có thể chọn nhiều mục).">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tiền sử bệnh lý">
        {[...items, NONE].map((c) => { const on = conditions.includes(c); return (
          <button key={c} type="button" aria-pressed={on} onClick={() => toggle(c)} className={cn('min-h-[48px] px-4 rounded-full border font-label text-label-lg cursor-pointer inline-flex items-center gap-1', on ? 'bg-soft-mint text-primary-dark border-primary-deep-teal' : 'bg-card-surface border-border-subtle text-dark-ink')}>
            {on && <span aria-hidden>✓</span>}{c}</button>) })}
      </div>
      <div className="flex flex-col gap-1.5"><label htmlFor="note" className="font-label text-label-lg">Dị ứng thuốc hoặc lưu ý khác (không bắt buộc)</label>
        <textarea id="note" rows={3} value={note} onChange={(e) => set({ note: e.target.value })} placeholder="Ví dụ: Dị ứng Penicillin, đang uống vitamin D..." className="w-full px-4 py-3 rounded-md border border-border-subtle bg-card-surface font-body text-body-md focus:border-primary-deep-teal outline-none" /></div>
      <p className="font-label text-label-sm text-secondary-text">Thông tin do bạn nhập, chưa được cơ sở y tế xác minh.</p>
      <Button full onClick={() => nav('/onboarding/consent')}>Tiếp tục</Button>
    </OnboardingShell>
  )
}
