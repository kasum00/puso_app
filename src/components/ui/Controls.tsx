import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { cn } from '@/utils/format'
import { Icon } from './Icon'

const field = 'w-full min-h-[48px] px-4 rounded-md bg-card-surface border border-border-subtle text-dark-ink font-body text-body-md placeholder:text-missing-data focus:border-primary-deep-teal focus:ring-2 focus:ring-primary-deep-teal/30 outline-none'

export const Input = forwardRef<HTMLInputElement, { label: string; error?: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>>(function Input({ label, error, hint, className, id, ...rest }, ref) {
  const gen = useId(); const fid = id ?? gen
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fid} className="font-label text-label-lg text-dark-ink">{label}</label>
      <input id={fid} ref={ref} aria-invalid={!!error} aria-describedby={error ? `${fid}-err` : hint ? `${fid}-hint` : undefined} className={cn(field, error && 'border-urgent', className)} {...rest} />
      {hint && !error && <p id={`${fid}-hint`} className="font-label text-label-sm text-secondary-text">{hint}</p>}
      {error && <p id={`${fid}-err`} role="alert" className="font-label text-label-sm text-on-urgent-surface flex items-center gap-1"><Icon name="error" className="text-[1rem]" />{error}</p>}
    </div>
  )
})
export const Select = forwardRef<HTMLSelectElement, { label: string; error?: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>>(function Select({ label, error, children, id, ...rest }, ref) {
  const gen = useId(); const fid = id ?? gen
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fid} className="font-label text-label-lg text-dark-ink">{label}</label>
      <select id={fid} ref={ref} aria-invalid={!!error} className={cn(field, error && 'border-urgent')} {...rest}>{children}</select>
      {error && <p role="alert" className="font-label text-label-sm text-on-urgent-surface">{error}</p>}
    </div>
  )
})

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className="inline-flex items-center justify-center min-h-[48px] min-w-[56px] cursor-pointer disabled:opacity-50">
      <span className={cn('relative w-12 h-7 rounded-full transition-colors duration-state-change', checked ? 'bg-primary-deep-teal' : 'bg-missing-data')}>
        <span className={cn('absolute top-0.5 w-6 h-6 rounded-full bg-white flex items-center justify-center transition-all duration-state-change', checked ? 'left-[22px]' : 'left-0.5')}>
          <Icon name={checked ? 'check' : 'close'} className={cn('text-[0.875rem]', checked ? 'text-primary-deep-teal' : 'text-missing-data')} />
        </span>
      </span>
    </button>
  )
}
export function Checkbox({ checked, onChange, label, error }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; error?: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex items-start gap-3 min-h-[48px] py-2 cursor-pointer">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-5 h-5 rounded-sm border-border-subtle accent-[#087F75] shrink-0" />
        <span className="font-body text-body-md text-dark-ink">{label}</span>
      </label>
      {error && <p role="alert" className="font-label text-label-sm text-on-urgent-surface">{error}</p>}
    </div>
  )
}
export function SegmentedControl<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; label: string; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn('grid gap-1 p-1 bg-card-surface border border-border-subtle rounded-md', className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onChange(o.id)}
          className={cn('min-h-[48px] px-3 rounded-sm font-label text-label-lg transition-colors duration-state-change ease-state-change cursor-pointer', value === o.id ? 'bg-soft-mint text-on-soft-mint' : 'text-secondary-text hover:text-dark-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
