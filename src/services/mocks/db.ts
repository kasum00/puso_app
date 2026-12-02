import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import * as S from '@/constants/seed'
import type {
  Alert, Appointment, CareTask, Consent, Device, DoseLog, FamilyPermission, HealthGoal, HealthRecord, Medication,
  Notification, PreventionProgram, EmergencyEvent, FamilyMember, DataRequest, DataAccessLogEntry,
} from '@/types/domain'

/** "Backend giả lập" trong bộ nhớ. Chỉ lưu dữ liệu demo không nhạy cảm vào localStorage. */
export interface MockDb {
  sessionUserId: string | null
  pendingOtp: boolean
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
  notifications: Notification[]
  manualEntries: { id: string; label: string }[]
  bpOverride: Record<string, { sys: number; dia: number; pulse?: number }>
  shares: { id: string; recipient: string; scope: string; expiry: string }[]
  connectedProviderIds: string[]
  dataRequests: DataRequest[]
  accessLog: DataAccessLogEntry[]
  emergency: EmergencyEvent
  reset: () => void
}

const idle: EmergencyEvent = { id: 'em-demo', startedAt: '', state: 'idle', simulated: true, timeline: [] }
const seedState = () => ({
  sessionUserId: null as string | null,
  pendingOtp: false,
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
  notifications: structuredClone(S.NOTIFICATIONS),
  manualEntries: [] as { id: string; label: string }[],
  bpOverride: {} as Record<string, { sys: number; dia: number; pulse?: number }>,
  shares: [] as { id: string; recipient: string; scope: string; expiry: string }[],
  connectedProviderIds: S.PROVIDERS.filter((p) => p.connected).map((p) => p.id),
  dataRequests: structuredClone(S.DATA_REQUESTS),
  accessLog: structuredClone(S.ACCESS_LOG),
  emergency: structuredClone(idle),
})

export const useMockDb = create<MockDb>()(
  persist(
    (set) => ({ ...seedState(), reset: () => set(seedState()) }),
    { name: 'puso-demo-db-v1', storage: createJSONStorage(() => localStorage), version: 1,
      partialize: (s) => { const { reset: _r, ...rest } = s; void _r; return rest } },
  ),
)
export const db = () => useMockDb.getState()
export const patchDb = (p: Partial<MockDb> | ((s: MockDb) => Partial<MockDb>)) => useMockDb.setState(p as never)
