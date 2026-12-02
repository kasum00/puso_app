import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { latencyMs } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'
import { useUi } from '@/stores/ui'
import { pickVietnamese } from '@/hooks/useSpeech'
import { TrendChart } from '@/components/charts/TrendChart'
import { ReadAloudButton } from '@/components/a11y/ReadAloudButton'
import AccessibilitySettings from '@/features/settings/pages/AccessibilitySettings'
import Home from '@/features/dashboard/pages/Home'
// @ts-expect-error -- file cấu hình JS không có khai báo kiểu
import tailwind from '../../tailwind.config.js'

const wrap = (ui: ReactNode, path = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter>
  </QueryClientProvider>)

/** Giả lập SpeechSynthesis (jsdom không có). */
function mockSpeech(voices: { lang: string; name: string }[]) {
  const speak = vi.fn(); const cancel = vi.fn()
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak, cancel, addEventListener: vi.fn(), removeEventListener: vi.fn() } })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { lang = ''; rate = 1; voice: unknown = null; onend: unknown; onerror: unknown; constructor(public text: string) {} } })
  return { speak, cancel }
}
const unmockSpeech = () => { delete (window as unknown as Record<string, unknown>).speechSynthesis; delete (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance }

beforeEach(() => { latencyMs.value = 0; useMockDb.getState().reset(); useUi.setState({ activeMemberId: 'self', demoState: 'default', textScale: 'normal', simpleMode: false, voiceGuidance: false, highContrast: false }) })
afterEach(() => { cleanup(); unmockSpeech() })

describe('cỡ chữ', () => {
  it('mọi token cỡ chữ dùng rem để co giãn theo cài đặt (không dùng px cố định)', () => {
    const sizes = (tailwind as { theme: { extend: { fontSize: Record<string, [string, { lineHeight: string }]> } } }).theme.extend.fontSize
    for (const [k, [size, { lineHeight }]] of Object.entries(sizes)) { expect(size, k).toMatch(/rem$/); expect(lineHeight, k).toMatch(/rem$/) }
  })
  it('chọn "Rất lớn" lưu textScale = xlarge', async () => {
    wrap(<AccessibilitySettings />); const u = userEvent.setup()
    await u.click(screen.getByRole('radio', { name: 'Rất lớn' }))
    expect(useUi.getState().textScale).toBe('xlarge')
    expect(screen.getByRole('radio', { name: 'Rất lớn' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('chế độ đơn giản', () => {
  const data = [{ label: '01/12', value: 128, value2: 80 }, { label: '02/12', value: 140, value2: 88, source: 'manual' as const }]
  it('biểu đồ đơn giản ẩn đường tâm trương; điểm nhập tay được đánh dấu và có chú thích', () => {
    useUi.setState({ simpleMode: true })
    const { container } = render(<TrendChart data={data} unit="mmHg" secondary summary="bp" />)
    expect(container.querySelectorAll('path')).toHaveLength(1)
    expect(screen.getAllByTestId('manual-point')).toHaveLength(1)
    expect(screen.getAllByText(/Người dùng nhập/).length).toBeGreaterThan(0)
  })
  it('Trang chủ ở chế độ đơn giản: ít chỉ số hơn, có thao tác nhanh, vẫn giữ nút SOS', async () => {
    useUi.setState({ simpleMode: true }); wrap(<Home />, '/home')
    expect(await screen.findByText('Nhịp tim')).toBeInTheDocument()
    expect(screen.queryByText('SpO₂')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Nhập số đo huyết áp/ })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /SOS/i }).length).toBeGreaterThan(0)
  })
})

describe('đọc to (Web Speech API)', () => {
  it('ưu tiên giọng vi-VN, rồi vi-*, nếu không có trả về null', () => {
    expect(pickVietnamese([{ lang: 'en-US', name: 'A' }, { lang: 'vi', name: 'B' }, { lang: 'vi-VN', name: 'C' }])?.name).toBe('C')
    expect(pickVietnamese([{ lang: 'en-US', name: 'A' }, { lang: 'vi', name: 'B' }])?.name).toBe('B')
    expect(pickVietnamese([{ lang: 'en-US', name: 'A' }])).toBeNull()
  })
  it('nút Đọc to ẩn khi chưa bật tùy chọn; không bao giờ tự đọc', () => {
    const { speak } = mockSpeech([{ lang: 'vi-VN', name: 'Linh' }])
    render(<ReadAloudButton text="Huyết áp 128 trên 82" />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument(); expect(speak).not.toHaveBeenCalled()
  })
  it('bấm Đọc to gọi speak với lang vi-VN; bấm lại để dừng', async () => {
    const { speak, cancel } = mockSpeech([{ lang: 'vi-VN', name: 'Linh' }]); useUi.setState({ voiceGuidance: true })
    render(<ReadAloudButton text="Huyết áp 128 trên 82" />); const u = userEvent.setup()
    expect(speak).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: /Đọc to/ }))
    expect(speak).toHaveBeenCalledTimes(1)
    const utt = speak.mock.calls[0][0] as { text: string; lang: string; voice: { name: string } }
    expect(utt.text).toContain('128'); expect(utt.lang).toBe('vi-VN'); expect(utt.voice.name).toBe('Linh')
    await u.click(screen.getByRole('button', { name: /Dừng đọc/ })); expect(cancel).toHaveBeenCalled()
  })
  it('không có giọng tiếng Việt → nói rõ, không tuyên bố có giọng Việt', () => {
    mockSpeech([{ lang: 'en-US', name: 'David' }]); wrap(<AccessibilitySettings />)
    expect(screen.getByText(/chưa có giọng đọc tiếng Việt/)).toBeInTheDocument()
  })
  it('trình duyệt không hỗ trợ → công tắc bị vô hiệu và có thông báo', () => {
    wrap(<AccessibilitySettings />)
    expect(screen.getByText(/không hỗ trợ đọc to/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Đọc to bằng giọng nói' })).toBeDisabled()
  })
})
