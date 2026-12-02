/** Domain models của PUSO. Tất cả dữ liệu hiện tại là DỮ LIỆU GIẢ LẬP. */

export type MemberId = 'self' | 'father' | 'mother' | (string & {})
export type HealthStatus = 'stable' | 'attention' | 'urgent' | 'missing'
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
}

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
  simulated: true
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
}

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
}
export interface HealthReport {
  id: string
  scope: 'personal' | 'family'
  title: string
  periodLabel: string
  sections: { title: string; lines: string[] }[]
}
