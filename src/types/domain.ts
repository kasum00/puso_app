/** Domain models của PUSO. Tất cả dữ liệu hiện tại là DỮ LIỆU GIẢ LẬP. */

export type MemberId = 'self' | 'father' | 'mother' | (string & {})
/** 'restricted' = người dùng không được cấp quyền xem trạng thái (khác 'missing' = thiếu dữ liệu). */
export type HealthStatus = 'stable' | 'attention' | 'urgent' | 'missing' | 'restricted'
export type DataQualityLevel = 'good' | 'fair' | 'poor' | 'insufficient' | 'outdated'
/** Phân biệt dữ liệu do người dùng nhập, thiết bị và hồ sơ y tế đã xác minh */
export type MeasurementSource = 'watch' | 'cuff' | 'manual' | 'verified_record'
export type MetricKey = 'heartRate' | 'hrv' | 'bloodPressure' | 'spo2' | 'sleep' | 'activity' | 'temperature' | 'stress'

export interface User {
  id: string
  fullName: string
  shortName: string
  age: number
  gender: 'Nữ' | 'Nam'
  bloodType: string
  email: string
  phone: string
  planName: string
  planPricePerMonth: number
  role: 'self' | 'caregiver' | 'both'
}

export interface HealthProfile {
  memberId: MemberId
  heightCm: number
  weightKg: number
  conditions: string[]
  allergies: string[]
  smoker: boolean
  baselineBp: { sys: number; dia: number }
  baselineHr: number
  baselineSleepMin: number
  baselineDeepSleepMin: number
  activityGoalMin: number
  /** Máy chủ: false khi chưa đủ dữ liệu để có mức nền cá nhân (các trường baseline* khi đó vô nghĩa). Vắng mặt ở mock = có. */
  hasBaseline?: boolean
}

export interface FamilyMember {
  id: MemberId
  relationLabel: string // "Của tôi" | "Bố" | "Mẹ"
  fullName: string
  age: number
  status: HealthStatus
  statusLabel: string
  lastSyncMin: number | null // phút trước; null = chưa từng đồng bộ
  avatarUrl?: string
  phone?: string
  /** Các phạm vi dữ liệu đã bị ẩn khỏi bản ghi này do người xem không có quyền (selector-level redaction). */
  hidden?: AccessScope[]
}

/**
 * Phạm vi dữ liệu có thể chia sẻ trong gia đình. Danh mục này là hợp đồng giữa UI và (tương lai) backend.
 * Frontend chỉ MÔ PHỎNG việc thực thi — backend phải tự kiểm tra quyền ở phía máy chủ.
 */
export type AccessScope = 'summary' | 'vitals' | 'insights' | 'alerts' | 'meds' | 'appointments' | 'records' | 'sos' | 'device' | 'contact' | 'lifestyle' | 'lifestyle_sensitive' | 'care_requests'
/** Máy chủ: lời mời kết nối gia đình. */
export interface InvitationRow { id: string; direction: 'sent' | 'received'; relationLabel: string; counterpart: string; status: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled'; expiresLabel: string }
/** Máy chủ: quyền chủ dữ liệu đã cấp cho một người xem (người thân). */
export interface GrantRow { id: string; granteeType: 'user' | 'provider'; granteeUserId: string; granteeName: string; scopes: AccessScope[]; level: 'read' | 'read_write'; expiryLabel: string }
/** Máy chủ: yêu cầu truy cập gửi tới chủ dữ liệu. */
export interface IncomingAccessRequest { id: string; requesterName: string; scopes: AccessScope[]; message: string; createdLabel: string }
export interface AccessRequest { id: string; memberId: MemberId; scope: AccessScope; status: 'pending'; createdLabel: string }

export interface DataQuality {
  level: DataQualityLevel
  label: string
}

export interface VitalMeasurement {
  id: string
  memberId: MemberId
  metric: MetricKey
  value: number
  value2?: number // tâm trương cho huyết áp
  unit: string
  takenAtLabel: string
  source: MeasurementSource
  quality: DataQuality
}

export interface MetricPoint {
  label: string
  value: number
  value2?: number
  /** Điểm do người dùng nhập tay (không phải thiết bị) */
  source?: 'manual'
}

/** Các chỉ số được phép nhập thủ công. HRV, căng thẳng, số bước chỉ đến từ thiết bị nên KHÔNG có ở đây. */
export type ManualMetric = 'bloodPressure' | 'heartRate' | 'spo2' | 'weight' | 'temperature' | 'glucose' | 'sleep'
export interface ManualMeasurement {
  id: string
  memberId: MemberId
  metric: ManualMetric
  /** Giá trị chính theo đơn vị chuẩn: mmHg (tâm thu), bpm, %, kg, °C, mmol/L, phút ngủ */
  value: number
  /** Tâm trương (chỉ huyết áp) */
  value2?: number
  /** Nhịp tim đi kèm khi đo huyết áp */
  pulse?: number
  unit: string
  /** Thời điểm đo, định dạng YYYY-MM-DDTHH:mm (giờ địa phương) */
  measuredAt: string
  /** Luôn là 'manual' — dữ liệu nhập tay không bao giờ được gắn nhãn thiết bị/đã xác minh */
  source: 'manual'
  /** Bối cảnh đo đường huyết */
  context?: 'fasting' | 'postMeal' | 'random'
  note?: string
  createdAt: string
  updatedAt?: string
}

export type Range = '1d' | '7d' | '30d' | '90d'

export interface HealthInsight {
  id: string
  memberId: MemberId
  title: string
  body: string
  advice?: string
  disclaimer: string
}

export interface RiskFactor {
  id: string
  label: string
  detail: string
  kind: 'risk' | 'protective' | 'unknown'
}

export interface RiskAssessment {
  memberId: MemberId
  /** Trạng thái trung thực từ máy chủ; vắng mặt ở mock (= 'available'). `level` chỉ có nghĩa khi status = 'available'. */
  status?: 'available' | 'not_available' | 'insufficient_data' | 'withheld_low_confidence' | 'consent_required'
  missingData?: string[]
  /** 0–1 */
  completeness?: number
  level: 'low' | 'moderate' | 'elevated' | 'insufficient'
  levelLabel: string
  assessedOn: string
  summary: string
  factors: RiskFactor[]
  trend: { label: string; levelIndex: number }[]
  uncertainty?: string
}

export type AlertSeverity = 'attention' | 'urgent'
export type AlertState = 'new' | 'acknowledged' | 'followUp' | 'resolved'
export interface Alert {
  id: string
  memberId: MemberId
  severity: AlertSeverity
  title: string
  detail: string
  timeLabel: string
  read: boolean
  state: AlertState
  suggestedActions: string[]
  readingLabel?: string
}

export interface EmergencyEvent {
  id: string
  startedAt: string
  state: 'idle' | 'countdown' | 'active' | 'cancelled' | 'completed'
  /** true: mô phỏng (mock). false: sự kiện thật ghi ở máy chủ — vẫn KHÔNG có điều phối cấp cứu. */
  simulated: boolean
  timeline: { time: string; text: string }[]
}

export interface Medication {
  id: string
  memberId: MemberId
  name: string
  dose: string
  slot: string // "07:30"
  mealNote: string
  active: boolean
  purpose?: string
}
export type DoseStatus = 'pending' | 'taken' | 'missed'
export interface MedicationAdherence {
  memberId: MemberId
  takenDoses: number
  totalDoses: number
  windowDays: number
}
export interface DoseLog {
  id: string
  medicationId: string
  dateLabel: string
  status: DoseStatus
}

export interface CareTask {
  id: string
  memberId: MemberId
  title: string
  assignee: string
  dueLabel: string
  done: boolean
  icon?: string
}

/** Việc nhờ người thân (Phase 35): YÊU CẦU gửi tới chủ dữ liệu, chọn từ danh sách cố định (không văn bản tự do). Chỉ chủ dữ liệu trả lời; trả lời không ghi gì về sức khỏe. */
export type CareKind = 'measure_bp' | 'measure_glucose' | 'take_meds' | 'call_back' | 'check_in'
export type NudgeKind = 'measure_bp' | 'measure_glucose' | 'take_meds' | 'check_in' | 'general'
export interface CareRequestRow {
  id: string; memberId: MemberId; memberName: string; requesterId: string; requesterName: string; kind: CareKind
  status: 'open' | 'done' | 'declined' | 'cancelled'; dueLabel: string; createdLabel: string
}

export interface Doctor {
  id: string
  name: string
  specialty: string
  hospitalId: string
  experienceYears: number
  rating: number
  languages: string[]
  bio: string
  feeVnd: number
  nextSlot: string
}
export interface HealthcareProvider {
  id: string
  name: string
  address: string
  distanceKm: number
  specialties: string[]
  hours: string
  phone: string
  connected: boolean
  tagline: string
  unlisted?: boolean
  linkedSince?: string
  readOnly?: boolean
}
export interface DataRequest {
  id: string
  providerId: string
  providerName?: string
  doctorId: string
  memberId: MemberId
  scopes: { id: string; label: string; granted: boolean }[]
  days: number
  status: 'pending' | 'accepted' | 'declined'
}
export type AppointmentStatus = 'upcoming' | 'pending' | 'completed' | 'cancelled'
export interface Appointment {
  id: string
  patientId: MemberId
  doctorId: string
  hospitalId: string
  dateISO: string // yyyy-mm-dd
  dateLabel: string
  time: string
  status: AppointmentStatus
  reason: string
  note?: string
}

export interface Device {
  id: string
  name: string
  model: string
  connected: boolean
  batteryPct: number | null
  firmware: string
  latestFirmware?: string
  lastSyncLabel: string
  sensors: { id: string; label: string; ok: boolean; note?: string }[]
}

export interface HealthRecord {
  id: string
  memberId: MemberId
  title: string
  dateLabel: string
  provider: string
  kind: 'lab' | 'prescription' | 'imaging' | 'visit' | 'upload'
  origin: 'verified_record' | 'user_upload' | 'device'
  summary: string
  /** Máy chủ: trạng thái quét tệp đính kèm; vắng mặt = không có tệp (mock). */
  scanStatus?: 'pending' | 'clean' | 'infected' | 'failed'
  verified?: boolean
}

/** Máy chủ: chương trình phòng ngừa (chỉ nội dung đã được duyệt lâm sàng mới ghi danh được). */
export interface ProgramInfo { id: string; title: string; summary: string; weeks: number; approved: boolean }
export interface EnrollmentInfo { id: string; programId: string; title: string; memberId: MemberId; status: 'active' | 'completed' | 'withdrawn'; currentWeek: number; progress: number; actions: { id: string; title: string; done: boolean; week: number }[] }
/** Máy chủ: mục tiêu có tiến độ 0–1 do máy chủ tính; `target` theo `period`. */
export interface GoalInfo { id: string; memberId: MemberId; title: string; target: number; unit: string; period: 'day' | 'week'; progress: number; status: 'active' | 'achieved' | 'archived' }
export interface HealthGoal {
  id: string
  label: string
  target: number
  unit: string
  progress: number
  done: boolean
}
export interface PreventionProgram {
  id: string
  name: string
  enrolled: boolean
  weekIndex: number
  totalWeeks: number
  baselineBp: string
  actions: { id: string; label: string; done: boolean }[]
}

export interface Consent {
  id: string
  label: string
  description: string
  granted: boolean
  expiry: string
  required?: boolean
}
export interface FamilyPermission {
  memberId: MemberId
  viewer: string
  scopes: { id: string; label: string; description?: string; granted: boolean }[]
}
export interface DataAccessLogEntry {
  id: string
  who: string
  what: string
  whenLabel: string
}

export interface Notification {
  id: string
  title: string
  body: string
  timeLabel: string
  read: boolean
  category: 'alert' | 'appointment' | 'device' | 'medication' | 'system'
  linkTo?: string
  /** Thông báo về dữ liệu của người thân: chỉ hiển thị khi người xem có quyền tương ứng */
  memberId?: MemberId
  scope?: AccessScope
}
export interface HealthReport {
  id: string
  scope: 'personal' | 'family'
  title: string
  periodLabel: string
  generatedFrom: string
  sections: ReportSection[]
}
export interface ReportSection {
  title: string
  lines: string[]
  /** Báo cáo gia đình: thông tin thành viên và các phạm vi bị loại khỏi báo cáo vì chưa được chia sẻ */
  memberId?: MemberId
  status?: HealthStatus
  statusLabel?: string
  excluded?: AccessScope[]
}

/* ───────── Báo cáo lối sống (Phase 37): chỉ số liệu người dùng tự khai; thiếu ≠ 0; không điểm ───────── */
export interface LifestyleReportPillar { pillar: LifestylePillar; status: 'available' | 'no_data'; daysWithData: number; daysInPeriod: number; sources: ('self_report' | 'device')[]; figures?: Record<string, unknown> }
export interface LifestyleReportGoal { pillar: LifestylePillar; measure: string; direction: 'at_least' | 'at_most'; target: number; period: 'day' | 'week'; status: 'active' | 'achieved'; confirmedByUser: boolean; progress: { value: number | null; state: GoalState; fraction: number | null } }
export interface LifestyleReportGroup { group: 'lifestyle' | 'lifestyle_sensitive'; pillars: LifestyleReportPillar[]; goals: LifestyleReportGoal[] }
export interface LifestyleReportInfo {
  memberId: MemberId; period: { from: string; to: string }; generatedAt: string
  groups: LifestyleReportGroup[]
  /** Nhóm bị loại vì người thân chưa được chia sẻ phạm vi tương ứng (chỉ phạm vi, không có dữ liệu). */
  excluded: ('lifestyle' | 'lifestyle_sensitive')[]
}

/* ───────── Lối sống (Phase 32): chỉ dữ liệu TỰ KHAI — không giá trị cảm biến, không điểm, không ngưỡng ───────── */
export type LifestylePillar = 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social'
export interface PillarState { pillar: LifestylePillar; status: 'available' | 'no_data' | 'not_available'; daysWithData7d: number | null; lastRecordedAt: string | null; sources: ('self_report' | 'device')[] }
export interface LifestyleEntryInfo {
  id: string; pillar: LifestylePillar; localDate: string; occurredAt: string; source: 'self_report'
  steps: number | null; activeMinutes: number | null; workoutType: string | null
  sleepMinutes: number | null; bedtime: string | null; wakeTime: string | null; awakenings: number | null; note: string | null
  /** Dinh dưỡng (Phase 33): nhãn người dùng tự chọn. `null` = chưa khai (KHÔNG phải 0); 0 = người dùng khai "không". */
  kind?: 'workout' | 'sleep_diary' | 'meal' | 'diet_habit' | 'stress_checkin' | 'relaxation' | 'substance_log' | 'social_contact'
  mealType?: string | null; foodGroups?: string[]; description?: string | null; portion?: string | null
  vegetableTimes?: number | null; fruitTimes?: number | null; sugaryDrinkTimes?: number | null; saltyFoodTimes?: number | null
  /** Căng thẳng / chất có hại (Phase 34, NHẠY CẢM): người dùng tự nhập. `null` = chưa khai; 0 chỉ khi người dùng khai 0. */
  stressLevel?: number | null; mood?: number | null; triggers?: string[]; relaxationType?: string | null; relaxationMinutes?: number | null; substance?: string | null; substanceCount?: number | null
  /** Kết nối xã hội (Phase 35, NHẠY CẢM): người dùng tự ghi, KHÔNG suy từ tin nhắn/danh bạ/vị trí. `null` = chưa khai. */
  socialType?: string | null; socialWith?: string | null; socialMinutes?: number | null; supportLevel?: number | null
}
export interface LifestyleSummaryInfo {
  status: 'available' | 'no_data'; from: string; to: string; days: number; daysWithData: number
  activity: { totalSteps: number | null; totalActiveMinutes: number | null; workouts: number } | null
  sleep: { nights: number; averageSleepMinutes: number | null; diaryNights: number; averageAwakenings: number | null } | null
  /** Chỉ đếm/tổng từ những gì đã khai. Mục chưa từng khai vắng mặt trong `habits` (không phải 0). */
  stress?: StressSummary | null
  substances?: SubstanceSummary | null
  social?: SocialSummary | null
  nutrition?: { mealsLogged: number; daysWithMeals: number; byMealType: Record<string, number>; mealsWithGroup: Record<string, number>; habits: Partial<Record<HabitField, { daysReported: number; total: number; daysNone: number }>> } | null
}
export interface SocialSummary { contacts: number; daysWithContact: number; byType: Record<string, number>; byWith: Record<string, number>; minutesReported: number; totalMinutes: number | null; support: { reports: number; average: number | null } }
export interface SocialLogInput { occurredAt: string; socialType: string; socialWith?: string; socialMinutes?: number; supportLevel?: number; note?: string }
export type SubstanceId = 'tobacco' | 'vaping' | 'alcohol' | 'passive_smoke'
export interface CountBlock { daysReported: number; total: number; daysNone: number }
export interface StressSummary { checkins: number; daysWithCheckins: number; stressLevel: { reports: number; average: number | null }; mood: { reports: number; average: number | null }; triggerCounts: Record<string, number>; relaxation: { sessions: number; minutesReported: number; totalMinutes: number | null; byType: Record<string, number> } }
export interface SubstanceSummary { entries: number; bySubstance: Partial<Record<SubstanceId, CountBlock>> }
export type HabitField = 'vegetableTimes' | 'fruitTimes' | 'sugaryDrinkTimes' | 'saltyFoodTimes'
export interface MealLogInput { occurredAt: string; mealType: string; foodGroups?: string[]; description?: string; portion?: string }
export interface StressLogInput { occurredAt: string; stressLevel?: number; mood?: number; triggers?: string[]; note?: string }
export interface RelaxationLogInput { occurredAt: string; relaxationType: string; relaxationMinutes?: number; note?: string }
export interface SubstanceLogInput { date: string; substance: SubstanceId; substanceCount: number; note?: string }
export interface HabitLogInput { date: string; vegetableTimes?: number; fruitTimes?: number; sugaryDrinkTimes?: number; saltyFoodTimes?: number }
/** `null` xóa trường tùy chọn; không gửi = giữ nguyên. */
export interface EntryPatchInput { socialType?: string; socialWith?: string | null; socialMinutes?: number | null; supportLevel?: number | null; stressLevel?: number | null; mood?: number | null; triggers?: string[]; relaxationType?: string; relaxationMinutes?: number | null; substance?: SubstanceId; substanceCount?: number; occurredAt?: string; mealType?: string; foodGroups?: string[]; description?: string | null; portion?: string | null; note?: string | null
  vegetableTimes?: number | null; fruitTimes?: number | null; sugaryDrinkTimes?: number | null; saltyFoodTimes?: number | null }
export interface ActivityLogInput { steps?: number; activeMinutes?: number; workoutType?: string; note?: string }
export interface SleepLogInput { bedtime: string; wakeTime: string; awakenings?: number; note?: string }

/** Phase 36 (BD-103): mục tiêu lối sống do người dùng tự đặt; tiến độ tính từ ghi nhận tự khai ở kỳ hiện tại. `value: null` = chưa khai (không phải 0, không phải chưa đạt). */
export type GoalState = 'no_data' | 'in_progress' | 'met' | 'within_limit' | 'over_limit' | 'not_tracked'
export interface LifestyleGoalInfo {
  id: string; pillar: LifestylePillar; measure: string; direction: 'at_least' | 'at_most'; target: number; period: 'day' | 'week'; status: 'active' | 'achieved' | 'archived'
  dueDate: string | null; periodStart: string; periodEnd: string; progress: { value: number | null; state: GoalState; fraction: number | null }
}
export interface LifestyleGoalInput { pillar: LifestylePillar; measure: string; direction: 'at_least' | 'at_most'; target: number; period: 'day' | 'week' }
export interface LifestyleReminderInfo { id: string; pillar: LifestylePillar; localTime: string; weekdays: number[]; enabled: boolean; nextDueAt: string | null }
export interface LifestyleReminderInput { pillar: LifestylePillar; localTime: string; weekdays: number[] }


/* ───────── Phase 39: hồ sơ nguy cơ dài hạn (43 biến) và đọc giấy tờ bằng mô hình chạy trên máy chủ PUSO ───────── */
export type RiskVarStatus = 'provided' | 'unknown' | 'missing' | 'awaiting_device' | 'not_collected'
export type RiskOrigin = 'account' | 'self_reported' | 'document_extracted' | 'provider_import' | 'derived' | 'watch' | 'cuff' | 'manual' | 'verified_record' | 'import' | 'lifestyle'
export interface RiskVarInfo { no: number; code: string; status: RiskVarStatus; value: number | string | null; unit: string | null; observedOn: string | null; origin: RiskOrigin | null; recordId: string | null }
export interface RiskProfileInfo { inputs: { total: number; provided: number; unknown: number; missing: number; awaitingDevice: number }; vars: RiskVarInfo[]; disclaimer: string }
/** Một câu trả lời tự khai. Số: `valueNum` (+ `unit` nếu khác đơn vị chuẩn); còn lại: `valueCode`. */
export interface RiskAnswerInput { varCode: string; valueNum?: number; valueCode?: string; unit?: string; observedOn?: string }
export interface RiskObservationInfo { id: string; varCode: string; valueNum: number | null; valueCode: string | null; unit: string | null; originalValue: number | null; originalUnit: string | null; observedOn: string; source: 'self_reported' | 'document_extracted' | 'provider_import'; recordId: string | null }
export interface ReadingProposal { id: string; varCode: string; valueNum: number | null; valueCode: string | null; unit: string | null; observedOn: string | null; evidence: string | null; confidence: 'low' | 'medium' | 'high'; canonical: { value: number; unit: string } | null }
export interface DocumentReadingInfo { id: string; recordId: string; status: 'queued' | 'processing' | 'ready' | 'failed' | 'not_available' | 'confirmed' | 'discarded'; model: { name: string; version: string } | null; proposals: ReadingProposal[]; droppedCount: number; failureReason: string | null }
export interface ReadingConfirmItem { proposalId: string; varCode: string; valueNum?: number; valueCode?: string; unit?: string; observedOn: string }

// ===== Phase 43: PUSO Brain (MRI não). Người dùng KHÔNG thấy đầu ra AI; họ đọc kết quả bác sĩ đã ký. =====
export type ImagingRunStatus = 'queued' | 'processing' | 'completed' | 'abstained' | 'input_rejected' | 'not_available' | 'failed' | 'cancelled'
export type ImagingFinding = 'no_lesion_seen' | 'lesion_seen' | 'not_assessable'
export type ImagingAiAgreement = 'agree' | 'partly_agree' | 'disagree' | 'ai_not_used'
export interface ImagingSeriesInfo { sequence: 'FLAIR' | 'T1' | 'T1C' | 'T2' | 'DWI' | 'OTHER'; slices: number }
export interface ImagingStudyInfo {
  id: string; recordId: string; title: string; studyDate: string | null
  file: { scanStatus: 'pending' | 'clean' | 'infected' | 'failed' | null }
  series: ImagingSeriesInfo[]
  analysis: { id: string; status: ImagingRunStatus; requestedAt: string; completedAt: string | null } | null
  shares: { providerId: string; providerName: string; sharedAt: string }[]
  reviews: { id: string; providerName: string; reviewerName: string; finding: ImagingFinding; reportText: string; recommendation: string | null; signedAt: string; supersedesId: string | null }[]
  createdAt: string
}
export interface ImagingWorklistInfo { provider: { id: string; name: string }; items: { studyId: string; patientName: string; studyDate: string | null; sharedAt: string; analysis: { id: string; status: string } | null; reviewed: boolean }[] }
export interface ImagingReviewInfo { id: string; providerName: string; reviewerName: string; finding: ImagingFinding; aiAgreement: ImagingAiAgreement; reportText: string; recommendation: string | null; signedAt: string; supersedesId: string | null }
export interface ImagingReaderStudyInfo {
  studyId: string; patient: { name: string; birthYear: number | null; sex: string | null }; studyDate: string | null; series: ImagingSeriesInfo[]
  deidSummary: Record<string, unknown> | null
  aiRuns: { id: string; status: string; modelName: string | null; modelVersion: string | null; intendedUse: string; output: Record<string, unknown> | null; completedAt: string | null }[]
  disclaimer: string; reviews: ImagingReviewInfo[]
}
export interface ImagingReviewInput { aiRunId?: string; finding: ImagingFinding; aiAgreement: ImagingAiAgreement; reportText: string; recommendation?: string; supersedesId?: string }
