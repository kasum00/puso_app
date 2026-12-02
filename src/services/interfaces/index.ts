/**
 * Hợp đồng service. Hiện chỉ có mock; thay bằng REST/GraphQL client mà không phải sửa UI.
 * Lưu ý: quyền truy cập dữ liệu gia đình trong frontend chỉ là MÔ PHỎNG — backend thật phải thực thi phía server.
 */
import type {
  Alert, Appointment, CareTask, Consent, DataAccessLogEntry, Device, Doctor, FamilyMember, FamilyPermission, HealthGoal,
  HealthInsight, HealthProfile, HealthRecord, HealthReport, HealthcareProvider, Medication, MedicationAdherence, DoseLog,
  DataRequest, MemberId, MetricKey, MetricPoint, Notification, PreventionProgram, Range, RiskAssessment, User, DoseStatus, EmergencyEvent,
  AccessScope, AccessRequest, ManualMeasurement, ManualMetric,
} from '@/types/domain'
import type { ManualInput } from '@/utils/manualMetrics'
import type { LatestVitals } from '@/constants/seed'

export interface AuthService {
  getSession(): Promise<{ user: User } | null>
  login(phoneOrEmail: string, password: string): Promise<{ user: User }>
  register(input: { fullName: string; phone: string; password: string }): Promise<{ otpSent: true }>
  verifyOtp(code: string): Promise<void>
  logout(): Promise<void>
}
export interface UserService {
  getProfile(memberId: MemberId): Promise<HealthProfile>
  updateProfile(memberId: MemberId, patch: Partial<HealthProfile>): Promise<HealthProfile>
}
export interface HealthService {
  getLatest(memberId: MemberId): Promise<LatestVitals>
  getSeries(memberId: MemberId, metric: MetricKey, range: Range): Promise<MetricPoint[]>
  /** Số đo nhập tay (mới nhất trước). Yêu cầu quyền `vitals` với người thân. */
  listManual(memberId: MemberId, metric?: ManualMetric): Promise<ManualMeasurement[]>
  addManual(memberId: MemberId, metric: ManualMetric, input: ManualInput): Promise<ManualMeasurement>
  updateManual(id: string, input: ManualInput): Promise<ManualMeasurement>
  deleteManual(id: string): Promise<void>
}
export interface DeviceService {
  list(): Promise<Device[]>
  connect(id: string): Promise<Device>
  disconnect(id: string): Promise<void>
  startFirmwareUpdate(id: string): Promise<void>
  pairNew(): Promise<Device>
  calibrate(id: string, sensorId: string): Promise<void>
}
export interface FamilyService {
  listMembers(): Promise<FamilyMember[]>
  getMember(id: MemberId): Promise<FamilyMember>
  invite(input: { name: string; relation: string; contact: string }): Promise<void>
  getPermissions(memberId: MemberId): Promise<FamilyPermission>
  setPermission(memberId: MemberId, scopeId: AccessScope, granted: boolean): Promise<void>
  applyPreset(memberId: MemberId, presetId: string): Promise<void>
  /** Gửi yêu cầu cấp quyền tới người thân (mô phỏng — không tự cấp quyền). */
  requestAccess(memberId: MemberId, scope: AccessScope): Promise<void>
  listAccessRequests(): Promise<AccessRequest[]>
  listTasks(): Promise<CareTask[]>
  toggleTask(id: string): Promise<void>
  addTask(t: { memberId: MemberId; title: string; assignee: string; dueLabel: string }): Promise<void>
  sendNudge(memberId: MemberId): Promise<void>
}
/** Truy vấn quyết định truy cập. Không trả nội dung dữ liệu — chỉ trả có/không. */
export interface AccessService {
  getAccess(memberId: MemberId): Promise<{ memberId: MemberId; scopes: Record<AccessScope, boolean> }>
  /** Tìm chủ sở hữu của một tài nguyên (để route guard quyết định) mà không tiết lộ nội dung. null = không tồn tại. */
  resolveOwner(kind: 'alert' | 'record' | 'appointment' | 'medicationLog', id: string): Promise<MemberId | null>
}
export interface RiskService {
  get(memberId: MemberId): Promise<RiskAssessment>
  getPrograms(): Promise<{ program: PreventionProgram; goals: HealthGoal[] }>
  enroll(): Promise<void>
  toggleProgramAction(id: string): Promise<void>
  addGoal(g: Omit<HealthGoal, 'id' | 'done'>): Promise<void>
  advanceGoal(id: string): Promise<void>
}
export interface AIService {
  getInsight(memberId: MemberId): Promise<HealthInsight>
  ask(prompt: string): Promise<{ id: string; text: string; links?: { label: string; to: string }[] }>
}
export interface AlertService {
  list(): Promise<Alert[]>
  get(id: string): Promise<Alert>
  setState(id: string, state: Alert['state']): Promise<void>
  markRead(id: string): Promise<void>
}
export interface EmergencyService {
  getEvent(): Promise<EmergencyEvent>
  start(): Promise<void>
  cancel(): Promise<void>
  activate(): Promise<void>
  complete(): Promise<void>
  reset(): Promise<void>
  /** Thẻ y tế khẩn cấp. Với người thân cần quyền `sos`. */
  getMedicalCard(memberId: MemberId): Promise<MedicalCardData>
}
export interface MedicalCardData {
  memberId: MemberId; fullName: string; age: number; sex: string; bloodType: string
  conditions: string[]; allergies: string[]; medications: string[]
  contact: { name: string; relation: string; phone: string } | null
}
export interface AppointmentService {
  providers(): Promise<HealthcareProvider[]>
  doctors(): Promise<Doctor[]>
  list(): Promise<Appointment[]>
  book(input: { patientId: MemberId; doctorId: string; dateISO: string; dateLabel: string; time: string; reason: string }): Promise<Appointment>
  cancel(id: string): Promise<void>
  reschedule(id: string, dateISO: string, dateLabel: string, time: string): Promise<void>
  dataRequests(): Promise<DataRequest[]>
  respondDataRequest(id: string, accept: boolean, scopeIds: string[]): Promise<void>
  getAppointment(id: string): Promise<Appointment>
}
export interface MedicationService {
  list(memberId: MemberId): Promise<Medication[]>
  logs(memberId: MemberId): Promise<DoseLog[]>
  adherence(memberId: MemberId): Promise<MedicationAdherence>
  setDose(logId: string, status: DoseStatus): Promise<void>
  add(m: Omit<Medication, 'id' | 'active'>): Promise<void>
}
export interface RecordService {
  list(memberId: MemberId): Promise<HealthRecord[]>
  get(id: string): Promise<HealthRecord>
  upload(memberId: MemberId, title: string): Promise<void>
}
export interface ReportService {
  get(scope: 'personal' | 'family'): Promise<HealthReport>
  share(scope: 'personal' | 'family', recipient: string, days: number): Promise<void>
  shares(): Promise<{ id: string; recipient: string; scope: string; expiry: string }[]>
}
export interface ConsentService {
  list(): Promise<Consent[]>
  set(id: string, granted: boolean): Promise<void>
  accessLog(): Promise<DataAccessLogEntry[]>
}
export interface NotificationService {
  list(): Promise<Notification[]>
  markRead(id: string): Promise<void>
  markAllRead(): Promise<void>
}

export interface Services {
  auth: AuthService; access: AccessService; user: UserService; health: HealthService; device: DeviceService; family: FamilyService
  risk: RiskService; ai: AIService; alert: AlertService; emergency: EmergencyService; appointment: AppointmentService
  medication: MedicationService; record: RecordService; report: ReportService; consent: ConsentService
  notification: NotificationService
}
