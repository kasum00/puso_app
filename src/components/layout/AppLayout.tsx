import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { BottomNavigation } from '@/components/navigation/BottomNavigation'
import { Toast } from '@/components/layout/Toast'
import { DemoStateSelector } from '@/components/layout/DemoStateSelector'
import { OfflineBanner } from '@/components/ui/States'
import { useUi } from '@/stores/ui'
import { SCREENS } from '@/app/router/screens'
import { cn } from '@/utils/format'

/** Màn hình không thuộc tab nào trong registry (luồng toàn màn hình) sẽ ẩn thanh điều hướng. */
const noNavPatterns = SCREENS.filter((x) => !x.tab).map((x) => new RegExp('^' + x.path.replace(/:[^/]+/g, '[^/]+') + '$'))
export const showsNav = (p: string) => !noNavPatterns.some((r) => r.test(p))

export function AppLayout() {
  const { pathname } = useLocation()
  const { largeText, highContrast, reducedMotion, demoState } = useUi()
  useEffect(() => {
    const r = document.documentElement
    r.dataset.largeText = String(largeText); r.dataset.highContrast = String(highContrast); r.dataset.reducedMotion = String(reducedMotion)
  }, [largeText, highContrast, reducedMotion])
  const nav = showsNav(pathname)
  return (
    <div className={cn('min-h-screen max-w-[430px] mx-auto bg-app-background flex flex-col relative', nav ? 'pb-24' : 'pb-8')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card-surface focus:p-3">Bỏ qua điều hướng</a>
      {demoState === 'offline' && <div className="px-page-margin pt-3"><OfflineBanner /></div>}
      <div id="main" className="screen-enter flex-1 flex flex-col" key={pathname}><Outlet /></div>
      {nav && <BottomNavigation />}
      <Toast />
      {import.meta.env.DEV && <DemoStateSelector />}
      <ScrollRestoration />
    </div>
  )
}
