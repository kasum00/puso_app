import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import * as S from '@/constants/seed'
import type {
  Alert, Appointment, CareTask, Consent, Device, DoseLog, FamilyPermission, HealthGoal, HealthRecord, Medication,
  Notification, PreventionProgram, EmergencyEvent, FamilyMember, DataRequest, DataAccessLogEntry, ManualMeasurement, AccessRequest,
} from '@/types/domain'

/**
 * "Backend giả lập" trong bộ nhớ.
 * Bản demo lưu vào localStorage để số liệu người dùng nhập vẫn còn sau khi tắt/mở lại app (chỉ là dữ liệu thử nghiệm trên máy).
 * Sản phẩm thật không lưu dữ liệu y tế ở web storage; chế độ http không dùng kho này.
 */
export interface AccountInfo {
  fullName?: string; phone?: string; email?: string
  body?: { sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string; conditions: string[] }
}
export interface MockDb {
  sessionUserId: string | null
  pendingOtp: boolean
  /** Thông tin tài khoản do người dùng nhập khi đăng nhập/đăng ký (bản demo không dùng số điện thoại cố định). */
  account: AccountInfo | null
  /** true = tài khoản đăng ký mới: mọi dữ liệu bắt đầu trống, người dùng tự nhập. */
  blank: boolean
  pendingAccount: { fullName: string; phone: string; email: string } | null
  members: FamilyMember[]
  devices: Device[]
  alerts: Alert[]
  medications: Medication[]
  doseLogs: DoseLog[]
  tasks: CareTask[]
  appointments: Appointment[]
  records: HealthRecord[]
  goals: HealthGoal[]
  program: PreventionProgram
  consents: Consent[]
  permissions: FamilyPermission[]
  accessRequests: AccessRequest[]
  notifications: Notification[]
  manualMeasurements: ManualMeasurement[]
  shares: { id: string; recipient: string; scope: string; expiry: string }[]
  connectedProviderIds: string[]
  dataRequests: DataRequest[]
  accessLog: DataAccessLogEntry[]
  emergency: EmergencyEvent
  reset: () => void
}

const idle: EmergencyEvent = { id: 'em-demo', startedAt: '', state: 'idle', simulated: true, timeline: [] }
export const seedState = () => ({
  sessionUserId: null as string | null,
  pendingOtp: false,
  account: null as AccountInfo | null,
  blank: false,
  pendingAccount: null as { fullName: string; phone: string; email: string } | null,
  members: structuredClone(S.MEMBERS),
  devices: structuredClone(S.DEVICES),
  alerts: structuredClone(S.ALERTS),
  medications: structuredClone(S.MEDICATIONS),
  doseLogs: structuredClone(S.DOSE_LOGS),
  tasks: structuredClone(S.CARE_TASKS),
  appointments: structuredClone(S.APPOINTMENTS),
  records: structuredClone(S.RECORDS),
  goals: structuredClone(S.GOALS),
  program: structuredClone(S.PROGRAM),
  consents: structuredClone(S.CONSENTS),
  permissions: structuredClone(S.PERMISSIONS),
  accessRequests: [] as AccessRequest[],
  notifications: structuredClone(S.NOTIFICATIONS),
  manualMeasurements: structuredClone(S.MANUAL_MEASUREMENTS),
  shares: [] as { id: string; recipient: string; scope: string; expiry: string }[],
  connectedProviderIds: S.PROVIDERS.filter((p) => p.connected).map((p) => p.id),
  dataRequests: structuredClone(S.DATA_REQUESTS),
  accessLog: structuredClone(S.ACCESS_LOG),
  emergency: structuredClone(idle),
})

export const useMockDb = create<MockDb>()(
  persist(
    (set) => ({ ...seedState(), reset: () => set((s) => ({ ...seedState(), sessionUserId: s.sessionUserId })) }),
    {
      name: 'puso-demo-db-v3', storage: createJSONStorage(() => localStorage), version: 3,
      // Dữ liệu phiên bản cũ có cấu trúc quyền khác → bỏ, nạp lại dữ liệu mẫu.
      migrate: () => seedState() as unknown as MockDb,
      partialize: (s) => { const { reset: _r, ...rest } = s; void _r; return rest },
    },
  ),
)
export const db = () => useMockDb.getState()
export const patchDb = (p: Partial<MockDb> | ((s: MockDb) => Partial<MockDb>)) => useMockDb.setState(p as never)
