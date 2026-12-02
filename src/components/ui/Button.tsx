import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/utils/format'
import { Icon } from './Icon'

type Variant = 'primary' | 'soft' | 'outline' | 'danger' | 'dangerSoft' | 'ghost'
const styles: Record<Variant, string> = {
  primary: 'bg-primary-deep-teal text-on-primary-deep-teal hover:bg-primary-dark',
  soft: 'bg-soft-mint text-on-soft-mint hover:bg-[#d6eee6]',
  outline: 'bg-card-surface text-primary-dark border border-border-subtle hover:bg-soft-mint',
  danger: 'bg-urgent text-on-urgent hover:bg-[#b92a38]',
  dangerSoft: 'bg-urgent-surface text-on-urgent-surface border border-urgent/20 hover:bg-urgent hover:text-on-urgent',
  ghost: 'text-primary-dark hover:bg-soft-mint',
}
interface Common { variant?: Variant; icon?: string; trailingIcon?: string; full?: boolean; children: ReactNode; className?: string }
const base = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-md font-label text-label-lg transition-colors duration-state-change ease-state-change cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'

export function Button({ variant = 'primary', icon, trailingIcon, full, children, className, type = 'button', ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={cn(base, styles[variant], full && 'w-full', className)} {...rest}>
      {icon && <Icon name={icon} className="text-[1.25rem]" />}{children}{trailingIcon && <Icon name={trailingIcon} className="text-[1.25rem]" />}
    </button>
  )
}
export function LinkButton({ to, variant = 'primary', icon, trailingIcon, full, children, className }: Common & { to: string }) {
  return (
    <Link to={to} className={cn(base, styles[variant], full && 'w-full', className)}>
      {icon && <Icon name={icon} className="text-[1.25rem]" />}{children}{trailingIcon && <Icon name={trailingIcon} className="text-[1.25rem]" />}
    </Link>
  )
}
export function IconButton({ icon, label, className, filled, ...rest }: { icon: string; label: string; filled?: boolean; className?: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} className={cn('relative inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-full bg-card-surface text-dark-ink border border-border-subtle hover:bg-soft-mint transition-colors duration-state-change ease-state-change cursor-pointer', className)} {...rest}>
      <Icon name={icon} filled={filled} className="text-[1.375rem]" />
    </button>
  )
}
