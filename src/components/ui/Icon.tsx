import { cn } from '@/utils/format'
export function Icon({ name, filled, className }: { name: string; filled?: boolean; className?: string }) {
  return <span aria-hidden="true" className={cn('material-symbols-outlined shrink-0', filled && 'icon-filled', className)}>{name}</span>
}
