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

interface UiState {
  activeMemberId: MemberId
  setActiveMember: (id: MemberId) => void
  demoState: DemoState
  setDemoState: (s: DemoState) => void
  largeText: boolean; highContrast: boolean; reducedMotion: boolean
  setA11y: (p: Partial<Pick<UiState, 'largeText' | 'highContrast' | 'reducedMotion'>>) => void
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
      largeText: false, highContrast: false, reducedMotion: false,
      setA11y: (p) => set(p),
      toast: null,
      showToast: (message, tone = 'success') => set({ toast: { id: Date.now(), message, tone } }),
      clearToast: () => set({ toast: null }),
    }),
    { name: 'puso-ui-v1', partialize: (s) => ({ activeMemberId: s.activeMemberId, largeText: s.largeText, highContrast: s.highContrast, reducedMotion: s.reducedMotion }) },
  ),
)
