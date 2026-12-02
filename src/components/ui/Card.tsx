import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/utils/format'
export function Card({ tone = 'plain', className, children, ...rest }: { tone?: 'plain' | 'mint' | 'ai' | 'attention' | 'urgent' | 'missing'; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  const t = { plain: 'bg-card-surface border-border-subtle', mint: 'bg-soft-mint border-ai-border', ai: 'bg-ai-surface border-ai-border', attention: 'bg-attention-surface border-needs-attention/30', urgent: 'bg-urgent-surface border-urgent/20', missing: 'bg-missing-surface border-border-subtle' }[tone]
  return <article className={cn('border rounded-xl p-5', t, className)} {...rest}>{children}</article>
}
export function ListCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden', className)}>{children}</div>
}
export function Section({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2">
          {title && <h2 className="font-title text-title-lg text-dark-ink">{title}</h2>}{action}
        </div>
      )}
      {children}
    </section>
  )
}
