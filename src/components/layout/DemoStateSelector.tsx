import { useState } from 'react'
import { DEMO_STATES, useUi } from '@/stores/ui'
import { useMockDb } from '@/services/mocks/db'
import { useQueryClient } from '@tanstack/react-query'

/** CHỈ HIỂN THỊ KHI import.meta.env.DEV — không có trong bản production. */
export function DemoStateSelector() {
  const [open, setOpen] = useState(false)
  const { demoState, setDemoState } = useUi()
  const qc = useQueryClient()
  return (
    <div className="fixed top-0 left-0 z-[60] text-[0.75rem]" data-testid="demo-selector">
      <button type="button" onClick={() => setOpen(!open)} className="min-h-[32px] px-2 rounded-full bg-dark-ink text-white font-label opacity-80">Demo: {demoState}</button>
      {open && (
        <div className="mt-1 w-56 bg-card-surface border border-border-subtle rounded-lg p-2 shadow-lg max-h-[70vh] overflow-y-auto">
          {DEMO_STATES.map((s) => (
            <button key={s.id} type="button" onClick={() => { setDemoState(s.id); setOpen(false) }} className="block w-full text-left px-2 py-2 rounded hover:bg-soft-mint font-label">{s.id === demoState ? '● ' : ''}{s.label}</button>
          ))}
          <button type="button" onClick={() => { useMockDb.getState().reset(); void qc.invalidateQueries(); setOpen(false) }} className="block w-full text-left px-2 py-2 rounded hover:bg-urgent-surface font-label border-t border-border-subtle mt-1">Đặt lại dữ liệu demo</button>
        </div>
      )}
    </div>
  )
}
