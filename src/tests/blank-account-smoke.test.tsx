/** Tài khoản đăng ký mới (dữ liệu trống): mở mọi màn không tham số, không được vỡ giao diện hay lộ dữ liệu mẫu của tài khoản mẫu. */
import { beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { latencyMs, mockServices } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { routes } from '@/app/router'
import { EXTRA_SCREENS, SCREENS } from '@/app/router/screens'

const paths = [...SCREENS, ...EXTRA_SCREENS].map((s) => s.path).filter((p) => !p.includes(':') && !p.startsWith('/dev') && p !== '/family/invite' && !['/welcome', '/login', '/register', '/register/otp'].includes(p))

beforeEach(async () => {
  latencyMs.value = 0; localStorage.clear(); useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default' } as never)
  await mockServices.auth.register({ fullName: 'Lê Thị Trắng', phone: '0977 111 222', email: '', password: 'matkhau-trang' } as never)
  await mockServices.auth.verifyOtp('123456')
})

describe('tài khoản mới — dữ liệu trống', () => {
  it('không còn tên/số liệu của tài khoản mẫu', async () => {
    const u = (await mockServices.auth.getSession())!.user
    expect(u.fullName).toBe('Lê Thị Trắng')
    expect((await mockServices.family.listMembers()).map((m) => m.id)).toEqual(['self'])
    expect(useMockDb.getState().alerts).toHaveLength(0)
    expect((await mockServices.health.getLatest('self')).have?.bp).toBe(false)
    expect((await mockServices.risk.get('self')).level).toBe('insufficient')
  })
  it(`mở ${paths.length} màn không vỡ`, async () => {
    const bad: string[] = []
    for (const p of paths) {
      const router = createMemoryRouter(routes, { initialEntries: [p] })
      const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>)
      await waitFor(() => expect(container.textContent?.length ?? 0).toBeGreaterThan(220), { timeout: 6000 }).catch(() => undefined)
      await new Promise((r) => setTimeout(r, 150))
      const t = container.textContent ?? ''
      if (/Unexpected Application Error|Something went wrong|Đã xảy ra lỗi|Minh Anh|Nguyễn Văn Minh|Trần Thị Lan/.test(t)) bad.push(`${p}: ${(/Unexpected Application Error|Something went wrong|Đã xảy ra lỗi|Minh Anh|Nguyễn Văn Minh|Trần Thị Lan/.exec(t) ?? [''])[0]}`)
      cleanup()
    }
    expect(bad).toEqual([])
  }, 600000)
})
