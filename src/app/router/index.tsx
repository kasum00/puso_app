import { Suspense, lazy } from 'react'
import type { ComponentType } from 'react'
import { createBrowserRouter, createHashRouter, Navigate, redirect } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { SCREENS, EXTRA_SCREENS } from './screens'
import { SkeletonList } from '@/components/ui/States'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { db } from '@/services/mocks/db'
import { apiMode, services } from '@/services'
import { session } from '@/services/http/client'
import { ScreenGate } from '@/components/access/ScreenGate'

type Loader = () => Promise<{ default: ComponentType }>
const modules = import.meta.glob('/src/features/*/pages/*.tsx') as Record<string, Loader>
export const findLoader = (module: string, file: string): Loader | undefined => modules[`/src/features/${module}/pages/${file}.tsx`]

function PendingScreen({ name }: { name: string }) {
  return (
    <div className="px-page-margin"><SubHeader title={name} />
      <EmptyState icon="construction" title="Màn hình đang được triển khai" body="Màn hình này đã có route hợp lệ nhưng chưa được hoàn thiện. Xem docs/PROGRESS.md." action={<LinkButton to="/home" variant="soft">Về trang chủ</LinkButton>} />
    </div>
  )
}
function NotFound() {
  return (
    <div className="px-page-margin"><SubHeader title="Không tìm thấy trang" back="/home" />
      <EmptyState icon="link_off" title="Không tìm thấy trang" body="Đường dẫn không tồn tại hoặc đã thay đổi." action={<LinkButton to="/home" variant="soft">Về trang chủ</LinkButton>} />
    </div>
  )
}
const publicPaths = ['/welcome', '/login', '/register', '/register/otp']
const guard = (path: string) => async () => {
  if (publicPaths.includes(path) || path.startsWith('/dev')) return null
  if (apiMode === 'http') {
    // The access token lives in memory only: after a reload the refresh cookie restores the session, or the user goes back to /welcome.
    if (session.hasToken() || (await services.auth.getSession().catch(() => null))) return null
    throw redirect('/welcome')
  }
  if (!db().sessionUserId) throw redirect('/welcome')
  return null
}

const children: RouteObject[] = [...SCREENS, ...EXTRA_SCREENS].map((s) => {
  const loader = findLoader(s.module, s.file)
  const Page = loader ? lazy(loader) : () => <PendingScreen name={s.name} />
  const page = <Suspense fallback={<div className="p-page-margin"><SkeletonList /></div>}><Page /></Suspense>
  return { path: s.path.replace(/^\//, ''), loader: guard(s.path), element: s.access ? <ScreenGate screen={s}>{page}</ScreenGate> : page }
})
// Trang chủ dev: bảng Interactive States (chỉ có trong DEV)
if (import.meta.env.DEV) {
  const states = import.meta.glob('/src/features/dev/pages/InteractiveStates.tsx') as Record<string, Loader>
  const l = Object.values(states)[0]
  if (l) { const P = lazy(l); children.push({ path: 'dev/states', element: <Suspense fallback={null}><P /></Suspense> }) }
}

/** Bảng route dùng chung cho trình duyệt và kiểm thử (createMemoryRouter). */
export const routes: RouteObject[] = [
  { path: '/', element: <AppLayout />, children: [{ index: true, element: <Navigate to="/home" replace /> }, ...children, { path: '*', element: <NotFound /> }] },
]
/** `VITE_ROUTER=hash` = bản demo đóng gói (link web / file tĩnh trên laptop): đường dẫn nằm sau dấu #, không cần máy chủ cấu hình rewrite. */
export const router = (import.meta.env.VITE_ROUTER === 'hash' ? createHashRouter : createBrowserRouter)(routes)
