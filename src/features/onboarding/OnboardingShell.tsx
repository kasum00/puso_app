import type { ReactNode } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
export function OnboardingShell({ title, step, back, heading, lead, children }: { title: string; step: number; back: string; heading: string; lead: string; children: ReactNode }) {
  return (
    <>
      <SubHeader title={title} back={back} right={<span className="font-label text-label-md text-secondary-text tabular-nums">Bước {step}/6</span>} />
      <div className="px-page-margin" role="progressbar" aria-valuemin={1} aria-valuemax={6} aria-valuenow={step} aria-label={`Bước ${step} trên 6`}>
        <div className="h-1.5 rounded-full bg-border-subtle overflow-hidden"><div className="h-full bg-primary-deep-teal rounded-full" style={{ width: `${(step / 6) * 100}%` }} /></div></div>
      <main className="px-page-margin pt-6 flex flex-col gap-section">
        <div><h2 className="font-headline text-headline-lg text-balance">{heading}</h2><p className="font-body text-body-md text-secondary-text mt-1 text-pretty">{lead}</p></div>
        {children}
      </main>
    </>
  )
}
