import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h)
  }, [open, onClose])
}
function Overlay({ open, onClose, children, label, sheet }: { open: boolean; onClose: () => void; children: ReactNode; label: string; sheet?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEscape(open, onClose)
  useEffect(() => { if (open) ref.current?.focus() }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-dark-ink/40" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}
        className={sheet ? 'screen-enter w-full max-w-[430px] bg-card-surface rounded-t-xl p-5 pb-8 max-h-[85vh] overflow-y-auto outline-none' : 'screen-enter w-[calc(100%-40px)] max-w-[390px] mb-[20vh] bg-card-surface rounded-xl p-5 outline-none'}>
        {children}
      </div>
    </div>, document.body)
}
export const BottomSheet = (p: { open: boolean; onClose: () => void; title: string; children: ReactNode }) => (
  <Overlay open={p.open} onClose={p.onClose} label={p.title} sheet>
    <h2 className="font-title text-title-lg mb-4">{p.title}</h2>{p.children}
  </Overlay>
)
/** Xác nhận trước các hành động quan trọng. */
export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = 'Quay lại', danger, onConfirm, onCancel }: { open: boolean; title: string; message: string; confirmLabel: string; cancelLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Overlay open={open} onClose={onCancel} label={title}>
      <h2 className="font-title text-title-lg mb-2">{title}</h2>
      <p className="font-body text-body-md text-secondary-text mb-5">{message}</p>
      <div className="flex flex-col gap-2">
        <Button variant={danger ? 'danger' : 'primary'} full onClick={onConfirm}>{confirmLabel}</Button>
        <Button variant="outline" full onClick={onCancel}>{cancelLabel}</Button>
      </div>
    </Overlay>
  )
}
