import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { MemberId } from '@/types/domain'

/** Trạng thái giao diện dùng chung (không phải dữ liệu nghiệp vụ). */
export type DemoState = 'default' | 'loading' | 'empty' | 'error' | 'offline' | 'permissionDenied' | 'sessionExpired' | 'deviceDisconnected' | 'lowBattery' | 'poorSensor' | 'insufficientData' | 'outdatedData'
export const DEMO_STATES: { id: DemoState; label: string }[] = [
  { id: 'default', label: 'Mặc định' }, { id: 'loading', label: 'Đang tải (skeleton)' }, { id: 'empty', label: 'Trống' },
  { id: 'error', label: 'Lỗi' }, { id: 'offline', label: 'Ngoại tuyến' }, { id: 'permissionDenied', label: 'Không có quyền' },
  { id: 'sessionExpired', label: 'Hết phiên' }, { id: 'deviceDisconnected', label: 'Mất kết nối thiết bị' },
  { id: 'lowBattery', label: 'Pin yếu' }, { id: 'poorSensor', label: 'Cảm biến kém' },
  { id: 'insufficientData', label: 'Thiếu dữ liệu' }, { id: 'outdatedData', label: 'Dữ liệu cũ' },
]

export type TextScale = 'normal' | 'large' | 'xlarge'
export const TEXT_SCALES: { id: TextScale; label: string; pct: number }[] = [{ id: 'normal', label: 'Tiêu chuẩn', pct: 100 }, { id: 'large', label: 'Lớn', pct: 115 }, { id: 'xlarge', label: 'Rất lớn', pct: 130 }]

interface UiState {
  activeMemberId: MemberId
  setActiveMember: (id: MemberId) => void
  demoState: DemoState
  setDemoState: (s: DemoState) => void
  /** Cỡ chữ: normal 100% • large 115% • xlarge 130% (token chữ dùng rem nên toàn bộ giao diện co giãn theo). */
  textScale: TextScale; highContrast: boolean; reducedMotion: boolean
  /** Chế độ đơn giản: giảm mật độ thông tin, ưu tiên trạng thái và hành động; luôn giữ cảnh báo, quyền riêng tư, SOS. */
  simpleMode: boolean
  /** Hiện nút "Đọc to" (chỉ đọc khi người dùng bấm — không tự đọc dữ liệu nhạy cảm). */
  voiceGuidance: boolean
  setA11y: (p: Partial<Pick<UiState, 'textScale' | 'highContrast' | 'reducedMotion' | 'simpleMode' | 'voiceGuidance'>>) => void
  toast: { id: number; message: string; tone: 'success' | 'info' | 'error' } | null
  showToast: (message: string, tone?: 'success' | 'info' | 'error') => void
  clearToast: () => void
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      activeMemberId: 'self',
      setActiveMember: (activeMemberId) => set({ activeMemberId }),
      demoState: 'default',
      setDemoState: (demoState) => set({ demoState }),
      textScale: 'normal', highContrast: false, reducedMotion: false, simpleMode: false, voiceGuidance: false,
      setA11y: (p) => set(p),
      toast: null,
      showToast: (message, tone = 'success') => set({ toast: { id: Date.now(), message, tone } }),
      clearToast: () => set({ toast: null }),
    }),
    {
      name: 'puso-ui-v1', version: 2,
      // Chỉ lưu tùy chọn giao diện (không có dữ liệu sức khỏe) trong localStorage.
      partialize: (s) => ({ activeMemberId: s.activeMemberId, textScale: s.textScale, highContrast: s.highContrast, reducedMotion: s.reducedMotion, simpleMode: s.simpleMode, voiceGuidance: s.voiceGuidance }),
      migrate: (old, v) => {
        const o = (old ?? {}) as Record<string, unknown>
        if (v < 2) return { ...o, textScale: o.largeText ? 'large' : 'normal', simpleMode: false, voiceGuidance: false }
        return o
      },
    },
  ),
)
