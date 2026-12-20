import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { BottomNavigation } from '@/components/navigation/BottomNavigation'
import { Toast } from '@/components/layout/Toast'
import { DemoStateSelector } from '@/components/layout/DemoStateSelector'
import { OfflineBanner } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { SCREENS, EXTRA_SCREENS } from '@/app/router/screens'
import { AiFab } from '@/features/ai/components/AiEntry'
import { cn } from '@/utils/format'

/** Màn hình không thuộc tab nào trong registry (luồng toàn màn hình) sẽ ẩn thanh điều hướng. */
const noNavPatterns = [...SCREENS, ...EXTRA_SCREENS].filter((x) => !x.tab).map((x) => new RegExp('^' + x.path.replace(/:[^/]+/g, '[^/]+') + '$'))
export const showsNav = (p: string) => !noNavPatterns.some((r) => r.test(p))

export function AppLayout() {
  const { pathname } = useLocation()
  const { textScale, highContrast, reducedMotion, simpleMode, demoState } = useUi()
  useEffect(() => {
    const r = document.documentElement
    r.dataset.textScale = textScale; r.dataset.highContrast = String(highContrast); r.dataset.reducedMotion = String(reducedMotion); r.dataset.simple = String(simpleMode)
  }, [textScale, highContrast, reducedMotion, simpleMode])
  // Dừng đọc khi đổi màn hình để không đọc tiếp dữ liệu của màn trước.
  useEffect(() => () => { if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel() }, [pathname])
  const nav = showsNav(pathname)
  return (
    <div className={cn('min-h-screen max-w-[430px] mx-auto bg-app-background flex flex-col relative', nav ? 'pb-24' : 'pb-8')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card-surface focus:p-3">Bỏ qua điều hướng</a>
      {demoState === 'offline' && <div className="px-page-margin pt-3"><OfflineBanner /></div>}
      <div id="main" className="screen-enter flex-1 flex flex-col" key={pathname}><Outlet /></div>
      {nav && <AiFab />}
      {nav && <BottomNavigation />}
      <Toast />
      {import.meta.env.DEV && <DemoStateSelector />}
      <ScrollRestoration />
    </div>
  )
}
