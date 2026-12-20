/** Phase 45/46 — Hệ sinh thái PUSO: màn hình đăng ký đủ; bản xem thử không có máy chủ thì KHÔNG hiện số liệu nào (không còn số giả). */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ComponentType } from 'react'
import { EXTRA_SCREENS } from '@/app/router/screens'
import { findLoader } from '@/app/router'
import CareLoop from '@/features/ecosystem/pages/CareLoop'
import ElderMode from '@/features/ecosystem/pages/ElderMode'
import Caregiver from '@/features/ecosystem/pages/Caregiver'
import VoiceStudio from '@/features/ecosystem/pages/VoiceStudio'
import DoctorReport from '@/features/ecosystem/pages/DoctorReport'
import MealLog from '@/features/ecosystem/pages/MealLog'
import Kitchen from '@/features/ecosystem/pages/Kitchen'
import FamilyTray from '@/features/ecosystem/pages/FamilyTray'
import Council from '@/features/ecosystem/pages/Council'
import Coach from '@/features/ecosystem/pages/Coach'
import Give from '@/features/ecosystem/pages/Give'
import Learn from '@/features/ecosystem/pages/Learn'
import { stepOf } from '@/features/ecosystem/pages/CareLoop'

const wrap = (Ui: ComponentType) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><Routes><Route path="*" element={<Ui />} /></Routes></MemoryRouter></QueryClientProvider>)

describe('Hệ sinh thái: đăng ký màn hình', () => {
  it('15 màn E0–E14, đều có trang, màn chữ lớn và buổi tập toàn màn hình', () => {
    const e = EXTRA_SCREENS.filter((s) => s.module === 'ecosystem')
    expect(e).toHaveLength(15)
    for (const s of e) expect(findLoader(s.module, s.file)).toBeTypeOf('function')
    expect(e.filter((s) => !s.tab).map((s) => s.id)).toEqual(['E2', 'E10'])
  })
})

describe('Không số giả: bản xem thử không nối máy chủ', () => {
  const data: [string, ComponentType][] = [['CareLoop', CareLoop], ['ElderMode', ElderMode], ['Caregiver', Caregiver], ['VoiceStudio', VoiceStudio], ['DoctorReport', DoctorReport],
    ['MealLog', MealLog], ['Kitchen', Kitchen], ['FamilyTray', FamilyTray], ['Council', Council]]
  for (const [name, Ui] of data) it(`${name} báo "không hiện số liệu nào"`, () => {
    wrap(Ui)
    expect(screen.getAllByText(/không hiện số liệu nào/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/\b\d{2,3}\/\d{2,3}\s*mmHg|\d+\s*kcal|\d+\s*xu\b/)
  })
  it('các màn nội dung tĩnh không còn xu hay số đóng góp', () => {
    for (const Ui of [Coach, Give, Learn]) { const r = wrap(Ui); expect(r.container.textContent).not.toMatch(/\d+\s*xu\b|suất cơm cho cụ neo đơn \(minh họa\)/); r.unmount() }
  })
})

describe('CareLoop: bậc nhắc tính từ giờ thật và cài đặt đã lưu', () => {
  const s = { phoneAfterMin: 5, familyAfterMin: 15, missAfterMin: 60, maxDeferMin: 30, postWatchMin: 60, bpRange: null }
  const at = new Date('2026-12-20T07:30:00+07:00').getTime()
  const d = (status: 'scheduled' | 'taken' = 'scheduled') => ({ id: 'x', scheduledFor: new Date(at).toISOString(), status, takenAt: null, medication: 'Amlodipine', doseText: '5mg', attestations: [] })
  it('đúng bậc theo phút trễ', () => {
    expect(stepOf(d(), s, at - 60_000)).toBe('upcoming')
    expect(stepOf(d(), s, at + 2 * 60_000)).toBe('band')
    expect(stepOf(d(), s, at + 6 * 60_000)).toBe('phone')
    expect(stepOf(d(), s, at + 16 * 60_000)).toBe('family')
    expect(stepOf(d(), s, at + 61 * 60_000)).toBe('late')
    expect(stepOf(d('taken'), s, at + 61 * 60_000)).toBe('taken')
  })
})
