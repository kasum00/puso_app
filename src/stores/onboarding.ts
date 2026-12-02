import { create } from 'zustand'
/** Bản nháp onboarding — chỉ lưu trong bộ nhớ (không ghi localStorage) vì chứa thông tin sức khỏe. */
interface Draft {
  role: 'both' | 'self' | 'senior'
  sex: 'Nữ' | 'Nam'; birthYear: string; height: string; weight: string; blood: string
  conditions: string[]; note: string
  consents: { vitals: boolean; ai: boolean; sos: boolean }
  set: (p: Partial<Omit<Draft, 'set'>>) => void
}
export const useOnboarding = create<Draft>((set) => ({
  role: 'both', sex: 'Nữ', birthYear: '1990', height: '162', weight: '54', blood: 'O (Rh+)', conditions: [], note: '',
  consents: { vitals: true, ai: true, sos: true }, set: (p) => set(p),
}))
