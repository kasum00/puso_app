import { useEffect } from 'react'
import { useUi } from '@/stores/ui'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/format'

export function Toast() {
  const { toast, clearToast } = useUi()
  useEffect(() => { if (!toast) return; const t = setTimeout(clearToast, 3500); return () => clearTimeout(t) }, [toast, clearToast])
  if (!toast) return null
  const tone = { success: 'bg-dark-ink text-white', info: 'bg-dark-ink text-white', error: 'bg-urgent text-on-urgent' }[toast.tone]
  return (
    <div role={toast.tone === 'error' ? 'alert' : 'status'} aria-live="polite" className="fixed bottom-24 inset-x-0 z-40 max-w-[430px] mx-auto px-page-margin pointer-events-none">
      <div className={cn('screen-enter rounded-md px-4 py-3 flex items-center gap-2 pointer-events-auto', tone)}>
        <Icon name={toast.tone === 'error' ? 'error' : 'check_circle'} filled className="text-[1.25rem]" /><p className="font-label text-label-lg">{toast.message}</p>
      </div>
    </div>
  )
}
