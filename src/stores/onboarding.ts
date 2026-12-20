import { create } from 'zustand'
/** Bản nháp onboarding — chỉ lưu trong bộ nhớ (không ghi localStorage) vì chứa thông tin sức khỏe. */
interface Draft {
  role: 'both' | 'self' | 'senior'
  sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string
  conditions: string[]; note: string
  consents: { vitals: boolean; ai: boolean; sos: boolean }
  set: (p: Partial<Omit<Draft, 'set'>>) => void
}
/** Mọi chế độ (kể cả demo): không điền sẵn ngày sinh, chiều cao, cân nặng, nhóm máu; các đồng thuận bắt đầu ở trạng thái từ chối (người dùng tự chọn). */
export const useOnboarding = create<Draft>((set) => ({
  role: 'both', sex: 'Nữ', birthDate: '', height: '', weight: '', blood: 'Chưa rõ', conditions: [], note: '',
  consents: { vitals: false, ai: false, sos: false }, set: (p) => set(p),
}))
