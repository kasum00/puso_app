/** Phase 46: mọi màn có trang, danh mục trỏ đúng route, và bản xem thử không nối máy chủ thì không hiện số liệu nào. */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, matchRoutes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ComponentType } from 'react'
import { SCREENS, EXTRA_SCREENS } from '@/app/router/screens'
import { findLoader } from '@/app/router'
import AllFeatures from '@/features/plus/pages/AllFeatures'
import BandCenter from '@/features/plus/pages/BandCenter'
import EcgSpot from '@/features/plus/pages/EcgSpot'
import EmergencyCase from '@/features/plus/pages/EmergencyCase'
import FirstAidTraining from '@/features/plus/pages/FirstAidTraining'
import Rewards from '@/features/plus/pages/Rewards'
import Services from '@/features/plus/pages/Services'
import Workout from '@/features/plus/pages/Workout'
import Recovery from '@/features/plus/pages/Recovery'
import FamilyNudges from '@/features/plus/pages/FamilyNudges'
import QuickLog from '@/features/plus/pages/QuickLog'
import Nearby from '@/features/plus/pages/Nearby'

const wrap = (Ui: ComponentType) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><Routes><Route path="*" element={<Ui />} /></Routes></MemoryRouter></QueryClientProvider>)

describe('Phase 46: đăng ký màn hình', () => {
  it('15 màn P0–P14 đều có trang', () => {
    const p = EXTRA_SCREENS.filter((s) => s.module === 'plus')
    expect(p).toHaveLength(15)
    for (const s of p) expect(findLoader(s.module, s.file)).toBeTypeOf('function')
  })
  it('mọi mục trong "Tất cả tính năng" trỏ tới route có thật', () => {
    render(<MemoryRouter><AllFeatures /></MemoryRouter>)
    const routes = [...SCREENS, ...EXTRA_SCREENS].map((s) => ({ path: s.path }))
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '')
    expect(links.length).toBeGreaterThan(40)
    for (const h of links) expect(matchRoutes(routes, h), h).not.toBeNull()
  })
})

describe('Phase 46: không số giả khi không có máy chủ', () => {
  const pages: [string, ComponentType][] = [['BandCenter', BandCenter], ['EcgSpot', EcgSpot], ['EmergencyCase', EmergencyCase], ['FirstAidTraining', FirstAidTraining], ['Rewards', Rewards],
    ['Services', Services], ['Workout', Workout], ['Recovery', Recovery], ['FamilyNudges', FamilyNudges], ['QuickLog', QuickLog], ['Nearby', Nearby]]
  for (const [name, Ui] of pages) it(`${name} báo "không hiện số liệu nào"`, () => {
    wrap(Ui)
    expect(screen.getAllByText(/không hiện số liệu nào/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\d+\s*bpm|\d+\s*xu\b|\d+\s*mmHg/)
  })
})
