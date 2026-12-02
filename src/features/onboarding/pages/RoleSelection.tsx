import { useNavigate } from 'react-router-dom'
import { OnboardingShell } from '../OnboardingShell'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useOnboarding } from '@/stores/onboarding'
import { useUi } from '@/stores/ui'
import { cn } from '@/utils/format'

const roles = [
  { id: 'both' as const, icon: 'family_restroom', title: 'Theo dõi bản thân & chăm sóc cha mẹ', body: 'Xem sức khỏe cá nhân và nhận cảnh báo từ xa cho bố mẹ.' },
  { id: 'self' as const, icon: 'favorite', title: 'Chủ động theo dõi sức khỏe cá nhân', body: 'Tối ưu vận động, giấc ngủ, huyết áp và phòng ngừa sớm.' },
  { id: 'senior' as const, icon: 'elderly', title: 'Người lớn tuổi — Giao diện chữ lớn', body: 'Hiển thị đơn giản, chữ to rõ ràng và nút SOS dễ chạm.' },
]
export default function RoleSelection() {
  const nav = useNavigate(); const { role, set } = useOnboarding(); const setA11y = useUi((s) => s.setA11y)
  return (
    <OnboardingShell title="Vai trò của bạn" step={3} back="/register/otp" heading="Bạn dùng PUSO cho mục đích nào?" lead="PUSO sẽ điều chỉnh giao diện và mức độ nhắc nhở phù hợp với nhu cầu của bạn.">
      <div role="radiogroup" aria-label="Chọn vai trò chính" className="flex flex-col gap-3">
        {roles.map((r) => {
          const on = role === r.id
          return (
            <button key={r.id} type="button" role="radio" aria-checked={on} onClick={() => set({ role: r.id })}
              className={cn('text-left rounded-xl p-4 flex items-start gap-3 border-2 min-h-[88px] cursor-pointer transition-colors duration-state-change', on ? 'bg-soft-mint border-primary-deep-teal' : 'bg-card-surface border-border-subtle hover:border-primary-deep-teal')}>
              <div className={cn('w-11 h-11 rounded-lg flex items-center justify-center shrink-0', on ? 'bg-primary-deep-teal text-white' : 'bg-soft-mint text-primary-deep-teal')}><Icon name={r.icon} className="text-[1.5rem]" /></div>
              <div className="flex-1"><p className="font-title text-title-md">{r.title}</p><p className="font-label text-label-md text-secondary-text">{r.body}</p></div>
              {on && <Icon name="check_circle" filled className="text-primary-deep-teal text-[1.5rem]" />}
            </button>)
        })}
      </div>
      <Button full onClick={() => { if (role === 'senior') setA11y({ textScale: 'large', simpleMode: true }); nav('/onboarding/profile') }}>Tiếp tục</Button>
    </OnboardingShell>
  )
}
