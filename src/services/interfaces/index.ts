/**
 * Hợp đồng service. Hiện chỉ có mock; thay bằng REST/GraphQL client mà không phải sửa UI.
 * Lưu ý: quyền truy cập dữ liệu gia đình trong frontend chỉ là MÔ PHỎNG — backend thật phải thực thi phía server.
 */
import type {
  Alert, Appointment, CareRequestRow, CareKind, NudgeKind, CareTask, Consent, DataAccessLogEntry, Device, Doctor, FamilyMember, FamilyPermission, HealthGoal,
  HealthInsight, HealthProfile, HealthRecord, HealthReport, HealthcareProvider, Medication, MedicationAdherence, DoseLog,
  DataRequest, MemberId, MetricKey, MetricPoint, Notification, PreventionProgram, Range, RiskAssessment, User, DoseStatus, EmergencyEvent,
  LifestylePillar, PillarState, LifestyleReportInfo, LifestyleGoalInfo, LifestyleGoalInput, LifestyleReminderInfo, LifestyleReminderInput, LifestyleEntryInfo, LifestyleSummaryInfo, ActivityLogInput, SleepLogInput, MealLogInput, HabitLogInput, EntryPatchInput, StressLogInput, RelaxationLogInput, SocialLogInput, SubstanceLogInput,
  RiskProfileInfo, RiskAnswerInput, RiskObservationInfo, DocumentReadingInfo, ReadingConfirmItem,
  ImagingStudyInfo, ImagingWorklistInfo, ImagingReaderStudyInfo, ImagingReviewInfo, ImagingReviewInput,
  AccessScope, AccessRequest, ManualMeasurement, ManualMetric, InvitationRow, GrantRow, IncomingAccessRequest, ProgramInfo, EnrollmentInfo, GoalInfo,
} from '@/types/domain'
import type { ManualInput } from '@/utils/manualMetrics'
import type { OnboardingInput } from '@/services/http/health'
import type { LatestVitals } from '@/constants/seed'

export interface AuthService {
  getSession(): Promise<{ user: User } | null>
  changePassword(currentPassword: string, newPassword: string): Promise<void>
  /** Ghi nhận yêu cầu xóa tài khoản (hoãn 30 ngày); phiên bị thu hồi. Trả về ngày dự kiến. */
  requestDeletion(currentPassword: string): Promise<{ scheduledFor: string }>
  login(phoneOrEmail: string, password: string): Promise<{ user: User }>
  register(input: { fullName: string; phone: string; password: string; email?: string }): Promise<{ otpSent: true }>
  verifyOtp(code: string): Promise<void>
  /** Gửi lại mã OTP cho phiên đăng ký đang chờ. */
  resendOtp(): Promise<void>
  logout(): Promise<void>
}
export interface UserService {
  getProfile(memberId: MemberId): Promise<HealthProfile>
  updateProfile(memberId: MemberId, patch: Partial<HealthProfile>): Promise<HealthProfile>
  /** Cuối onboarding (02c–02f): lưu hồ sơ, tiền sử, cân nặng, đồng thuận và đánh dấu hoàn tất. */
  saveOnboarding(d: OnboardingInput): Promise<void>
  /** Màn "Thông tin cá nhân" (sửa sau khi đã đăng ký): đọc/lưu chỉ số cơ thể, KHÔNG chạy lại onboarding và không đụng tới đồng thuận. */
  getBody(): Promise<BodyProfile>
  saveBody(d: BodyProfile): Promise<void>
}
export interface BodyProfile { sex: 'Nữ' | 'Nam'; birthDate: string; height: string; weight: string; blood: string }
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
  /** Lời nhắc trong ứng dụng (không SMS/push). Cần người thân đã cấp quyền "Gửi yêu cầu & nhắc"; tối đa 3 lần/ngày. */
  sendNudge(memberId: MemberId, kind?: NudgeKind): Promise<void>
  /** Phase 35 (máy chủ): `received` = người thân nhờ tôi; `sent` = tôi đã nhờ. Mock: rỗng. */
  listCareRequests(role: 'received' | 'sent'): Promise<CareRequestRow[]>
  sendCareRequest(input: { memberId: MemberId; kind: CareKind; dueAt?: string }): Promise<void>
  answerCareRequest(id: string, status: 'done' | 'declined'): Promise<void>
  cancelCareRequest(id: string): Promise<void>
  /** Máy chủ: lời mời kết nối, quyền đã cấp và yêu cầu truy cập gửi tới tôi (mock: rỗng). */
  listInvitations(): Promise<InvitationRow[]>
  respondInvitation(id: string, accept: boolean): Promise<void>
  cancelInvitation(id: string): Promise<void>
  removeMember(memberId: MemberId): Promise<void>
  listGrants(): Promise<GrantRow[]>
  setGrant(granteeUserId: string, scopes: AccessScope[]): Promise<void>
  applyGrantPreset(granteeUserId: string, presetId: string): Promise<void>
  revokeGrant(grantId: string): Promise<void>
  listIncomingRequests(): Promise<IncomingAccessRequest[]>
  respondRequest(id: string, approve: boolean): Promise<void>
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
export interface ProgramService {
  listPrograms(): Promise<ProgramInfo[]>
  listEnrollments(): Promise<EnrollmentInfo[]>
  enrollIn(programId: string): Promise<void>
  setAction(enrollmentId: string, actionId: string, done: boolean): Promise<void>
  listGoals(memberId: MemberId): Promise<GoalInfo[]>
  createGoal(g: { title: string; target: number; unit: string; period: 'day' | 'week' }): Promise<void>
  checkIn(goalId: string, value: number): Promise<void>
  setGoalStatus(goalId: string, status: GoalInfo['status']): Promise<void>
  weeklySummary(memberId: MemberId): Promise<{ weekStart: string; goals: { goalId: string; title: string; progress: number }[] }>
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
  /** Lịch trống công bố bởi cơ sở. `source: 'none'` = chưa có lịch công bố (không được bịa khung giờ). */
  availability(doctorId: string, from: string, to: string): Promise<{ source: 'partner' | 'manual_schedule' | 'none'; slots: { startsAt: string; time: string; dateISO: string }[] }>
  followUp(appointmentId: string): Promise<{ source: 'provider' | 'user_entered' | 'none'; items: { kind: string; text: string; dueLabel: string }[] }>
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
  /** Máy chủ: vé tải lên → PUT thẳng tới kho tệp → tạo hồ sơ; quét mã độc chạy bất đồng bộ (`scanStatus`). */
  uploadFile(i: { memberId: MemberId; title: string; type: HealthRecord['kind']; file: File; onProgress?: (pct: number) => void }): Promise<HealthRecord>
  /** Liên kết tải xuống sống 60 s; 409 FILE_NOT_READY / 410 FILE_BLOCKED được báo thẳng. */
  fileLink(recordId: string): Promise<{ url: string; expiresLabel: string }>
}
export interface ReportService {
  get(scope: 'personal' | 'family'): Promise<HealthReport>
  share(scope: 'personal' | 'family', recipient: string, days: number): Promise<{ url?: string } | void>
  shares(): Promise<{ id: string; recipient: string; scope: string; expiry: string; status?: 'active' | 'revoked' | 'expired'; views?: number }[]>
  revokeShare(id: string): Promise<void>
  /** Phase 37: báo cáo lối sống (số liệu tự khai) của chính mình hoặc của người thân được chia sẻ; `days` = kỳ báo cáo (mặc định 30). */
  lifestyle(memberId: MemberId, days?: number): Promise<LifestyleReportInfo>
  /** Liên kết chỉ có các trụ cột không riêng tư; trụ cột riêng tư không bao giờ nằm trong liên kết. */
  shareLifestyle(days: number): Promise<{ url?: string }>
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

/** Lối sống tự khai (Phase 32). Chỉ chính chủ ghi; người thân có scope `lifestyle` chỉ đọc. Không điểm/ngưỡng/nhận định. */
export interface LifestyleService {
  overview(memberId: MemberId): Promise<PillarState[]>
  summary(memberId: MemberId, pillar: 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social', days: 7 | 14 | 28): Promise<LifestyleSummaryInfo>
  listEntries(memberId: MemberId, pillar?: LifestylePillar): Promise<LifestyleEntryInfo[]>
  /** Đã có đồng thuận `lifestyle_self_report` chưa (cần trước khi ghi). */
  consentGranted(): Promise<boolean>
  grantConsent(): Promise<void>
  addActivity(input: ActivityLogInput): Promise<LifestyleEntryInfo>
  addSleep(input: SleepLogInput): Promise<LifestyleEntryInfo>
  addMeal(input: MealLogInput): Promise<LifestyleEntryInfo>
  addHabit(input: HabitLogInput): Promise<LifestyleEntryInfo>
  /** Nhạy cảm (Phase 34): chỉ chính chủ ghi; người thân cần scope `lifestyle_sensitive` riêng để đọc. */
  addStress(input: StressLogInput): Promise<LifestyleEntryInfo>
  addRelaxation(input: RelaxationLogInput): Promise<LifestyleEntryInfo>
  addSubstance(input: SubstanceLogInput): Promise<LifestyleEntryInfo>
  /** Nhạy cảm (Phase 35): người dùng tự chọn nhãn liên lạc; không suy từ tin nhắn/danh bạ/vị trí. */
  addSocial(input: SocialLogInput): Promise<LifestyleEntryInfo>
  /** Chỉ chính chủ; chỉ trường mô tả của ghi nhận dinh dưỡng (số bước/giờ ngủ: xóa và ghi lại). */
  updateEntry(id: string, patch: EntryPatchInput): Promise<LifestyleEntryInfo>
  deleteEntry(id: string): Promise<void>
  /** Phase 36: mục tiêu do người dùng đặt (không đề xuất ngưỡng); chỉ chính chủ ghi; đọc theo scope của trụ cột. */
  listGoals(memberId: MemberId, pillar?: LifestylePillar): Promise<LifestyleGoalInfo[]>
  addGoal(input: LifestyleGoalInput): Promise<LifestyleGoalInfo>
  updateGoal(id: string, patch: { target?: number; status?: 'active' | 'achieved' | 'archived' }): Promise<LifestyleGoalInfo>
  /** Nhắc nhở chỉ trong ứng dụng, của chính mình (không memberId). */
  listReminders(): Promise<LifestyleReminderInfo[]>
  addReminder(input: LifestyleReminderInput): Promise<LifestyleReminderInfo>
  updateReminder(id: string, patch: { localTime?: string; weekdays?: number[]; enabled?: boolean }): Promise<LifestyleReminderInfo>
  deleteReminder(id: string): Promise<void>
}
/**
 * Phase 39: hồ sơ nguy cơ dài hạn (43 biến). Chỉ chính chủ ghi; người thân có scope `records` chỉ đọc. Không điểm/ngưỡng/nhận định.
 * Đọc giấy tờ: mô hình chạy trên máy chủ PUSO chỉ ĐỀ XUẤT; người dùng xác nhận (và sửa) từng giá trị.
 */
export interface RiskProfileService {
  get(memberId: MemberId): Promise<RiskProfileInfo>
  answer(items: RiskAnswerInput[]): Promise<RiskProfileInfo>
  history(varCode: string): Promise<RiskObservationInfo[]>
  removeObservation(id: string): Promise<void>
  explain(varCode: string): Promise<{ text: string; source: 'catalog' | 'local_model'; disclaimer: string }>
  /** Đồng thuận `document_reading` (cần trước khi đọc giấy tờ). */
  readingConsentGranted(): Promise<boolean>
  grantReadingConsent(): Promise<void>
  startReading(recordId: string): Promise<DocumentReadingInfo>
  reading(id: string): Promise<DocumentReadingInfo>
  confirmReading(id: string, items: ReadingConfirmItem[]): Promise<{ added: number }>
  discardReading(id: string): Promise<void>
}
/**
 * Phase 43: PUSO Brain — MRI não. Người dùng tải zip DICOM (hồ sơ loại imaging), chia sẻ với cơ sở có bác sĩ đọc đã xác minh, xin gợi ý AI cho bác sĩ.
 * Người dùng không bao giờ thấy đầu ra AI; họ đọc kết quả bác sĩ đã ký. Phía bác sĩ: danh sách ca, xem gợi ý (kèm cảnh báo), ký kết quả, xuất FHIR.
 */
export interface ImagingService {
  list(): Promise<ImagingStudyInfo[]>
  get(id: string): Promise<ImagingStudyInfo>
  create(recordId: string, studyDate?: string): Promise<ImagingStudyInfo>
  share(id: string, providerId: string): Promise<ImagingStudyInfo>
  unshare(id: string, providerId: string): Promise<void>
  requestAnalysis(id: string): Promise<ImagingStudyInfo>
  remove(id: string): Promise<void>
  consentGranted(purpose: 'imaging_ai' | 'provider_sharing'): Promise<boolean>
  grantConsent(purpose: 'imaging_ai' | 'provider_sharing'): Promise<void>
  worklist(): Promise<ImagingWorklistInfo>
  readerStudy(id: string): Promise<ImagingReaderStudyInfo>
  sign(id: string, input: ImagingReviewInput): Promise<ImagingReviewInfo>
  fhir(reviewId: string): Promise<Record<string, unknown>>
}
export interface Services {
  auth: AuthService; access: AccessService; user: UserService; health: HealthService; device: DeviceService; family: FamilyService
  risk: RiskService; ai: AIService; alert: AlertService; emergency: EmergencyService; appointment: AppointmentService
  medication: MedicationService; record: RecordService; report: ReportService; consent: ConsentService
  notification: NotificationService; program: ProgramService; lifestyle: LifestyleService; riskProfile: RiskProfileService; imaging: ImagingService
}
