import { Switch } from '@/components/ui/Controls'
import { useId } from 'react'
import { cn } from '@/utils/format'

/** Hàng đồng thuận: nhãn, mô tả phạm vi bằng tiếng Việt dễ hiểu, thời hạn, tối thiểu 64px. */
export function ConsentControl({ label, description, checked, onChange, expiry, variant = 'switch', disabled, locked }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void; expiry?: string; variant?: 'switch' | 'checkbox'; disabled?: boolean; locked?: boolean }) {
  const id = useId()
  return (
    <div className={cn('bg-card-surface border border-border-subtle rounded-xl p-4 flex items-start gap-3 min-h-[64px]')}>
      {variant === 'checkbox' && <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 w-5 h-5 rounded-sm accent-[#087F75] shrink-0" />}
      <div className="flex-1 min-w-0">
        {variant === 'checkbox' ? <label htmlFor={id} className="font-title text-title-md block cursor-pointer">{label}</label> : <p className="font-title text-title-md">{label}</p>}
        <p className="font-label text-label-md text-secondary-text text-pretty">{description}</p>
        {expiry && <p className="font-label text-label-sm text-secondary-text mt-1">Hiệu lực: {expiry}{locked ? ' • Bắt buộc' : ''}</p>}
      </div>
      {variant === 'switch' && <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />}
    </div>
  )
}
