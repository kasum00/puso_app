import { useEffect, useRef } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/format'

/** 5 tab theo thiết kế đã duyệt. Không thêm tab khác. */
const tabs = [
  { to: '/home', label: 'Trang chủ', icon: 'home', match: ['/home'] },
  { to: '/health', label: 'Sức khỏe', icon: 'favorite', match: ['/health', '/ai', '/alerts', '/medications', '/reports'] },
  { to: '/family', label: 'Gia đình', icon: 'group', match: ['/family'] },
  { to: '/care', label: 'Chăm sóc', icon: 'medical_services', match: ['/care', '/appointments', '/prevention', '/plan'] },
  { to: '/profile', label: 'Cá nhân', icon: 'person', match: ['/profile', '/settings', '/devices', '/notifications', '/help', '/subscription', '/records', '/privacy'] },
]
export function BottomNavigation() {
  const { pathname } = useLocation()
  const ref = useRef<HTMLElement>(null)
  // Công bố chiều cao thanh điều hướng (thay đổi theo cỡ chữ) để thanh nhập liệu cố định đặt ngay phía trên.
  useEffect(() => {
    const el = ref.current; const root = document.documentElement
    if (!el) return
    const set = () => root.style.setProperty('--bottom-nav-h', `${el.offsetHeight}px`)
    set()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null
    ro?.observe(el)
    return () => { ro?.disconnect(); root.style.removeProperty('--bottom-nav-h') }
  }, [])
  return (
    <nav ref={ref} aria-label="Điều hướng chính" className="fixed bottom-0 inset-x-0 z-30 max-w-[430px] mx-auto bg-card-surface border-t border-border-subtle pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-5 items-center px-1 py-1.5">
        {tabs.map((t) => {
          const active = t.match.some((m) => pathname === m || pathname.startsWith(m + '/'))
          return (
            <NavLink key={t.to} to={t.to} aria-current={active ? 'page' : undefined}
              className={cn('flex flex-col items-center justify-center min-h-[52px] gap-0.5', active ? 'text-primary-deep-teal' : 'text-secondary-text hover:text-dark-ink')}>
              <Icon name={t.icon} filled={active} className="text-[1.5rem]" />
              <span className="font-label text-label-sm">{t.label}</span>
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
