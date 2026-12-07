import { create } from 'zustand'
/** Bản nháp onboarding — chỉ lưu trong bộ nhớ (không ghi localStorage) vì chứa thông tin sức khỏe. */
interface Draft {
  role: 'both' | 'self' | 'senior'
  sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string
  conditions: string[]; note: string
  consents: { vitals: boolean; ai: boolean; sos: boolean }
  set: (p: Partial<Omit<Draft, 'set'>>) => void
}
/** Chế độ máy chủ: không có giá trị mặc định bịa sẵn (ngày sinh, chiều cao, cân nặng, nhóm máu); đồng thuận bắt đầu từ chối. */
const live = import.meta.env.VITE_API_MODE === 'http'
export const useOnboarding = create<Draft>((set) => ({
  role: 'both', sex: 'Nữ', birthDate: live ? '' : '1990-01-01', height: live ? '' : '162', weight: live ? '' : '54', blood: live ? 'Chưa rõ' : 'O (Rh+)', conditions: [], note: '',
  consents: live ? { vitals: false, ai: false, sos: false } : { vitals: true, ai: true, sos: true }, set: (p) => set(p),
}))
