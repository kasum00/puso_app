/**
 * Phase 46 adapters: the phone screens that used to keep demo numbers in the browser now read and write ONLY through the API.
 * Shapes mirror backend/src/modules/{companion,ecosystem,emergency} responses (docs/backend/openapi.yaml). `me` = the signed-in person.
 */
import { api } from './client'

export interface Device { id: string; model: string; name: string | null; serialMasked: string; firmwareVersion: string | null; assignedMemberId: string; status: { connection: string; batteryPct: number | null; lastSyncAt: string | null } }
export interface EcgReview { conclusion: 'sinus_rhythm' | 'possible_af' | 'other_rhythm' | 'unreadable'; note: string | null; reviewedAt: string; doctorName: string | null }
export interface EcgItem { id: string; memberId: string; recordedAt: string; sampleRateHz: number; durationS: number; trigger: 'user' | 'ppg_irregular'; status: 'awaiting_review' | 'reviewed'; review: EcgReview | null; samplesUv?: number[] }
export interface WorklistItem { id: string; memberId: string; patientName: string | null; recordedAt: string; trigger: string; durationS: number }
export interface Wallet { balance: number; workoutXuToday: number; dailyWorkoutCap: number; entries: { id: string; delta: number; reason: 'quiz' | 'workout' | 'redemption'; at: string }[]; rules: { quizXuPerCorrect: number; xuPerVerifiedMinute: number; note: string } }
export interface QuizInfo { source: string; xuPerCorrect: number; levels: { level: number; id: string; name: string; topic: string; questions: { q: string; options: string[] }[]; myBest: number | null; xuPaid: boolean }[] }
export interface QuizResult { score: number; total: number; review: { correct: boolean; answer: number; why: string }[]; awardedXu: number; balance: number }
export interface Workout { id: string; activity: 'walk' | 'run' | 'cycle'; startedAt: string; endedAt: string; minutes: number; source: 'gps' | 'manual'; distanceM: number | null; avgKmh: number | null; verified: boolean; awardedXu: number; check?: { reason: string | null; speedBandKmh: [number, number] } }
export interface Workouts { items: Workout[]; last7Days: { sessions: number; minutes: number; distanceM: number } }
export interface Reward { id: string; title: string; description: string; partner: string | null; costXu: number }
export interface ServiceItem { id: string; kind: 'plan' | 'workshop' | 'accessory' | 'band_deposit'; title: string; description: string; priceVnd: number }
export interface ServiceOrder { id: string; serviceId: string; title: string; priceVnd: number; status: string; createdAt: string }
export interface RecoveryTask { id: string; title: string; kind: 'movement' | 'speech' | 'cognitive' | 'mood'; perWeek: number; exerciseId?: string; doneLast7Days: number | null }
export interface Recovery { plan: { condition: string; startsOn: string; clinicianName: string | null; updatedAt: string; tasks: RecoveryTask[] } | null; activities: { id: string; kind: string; taskId: string | null; score: number | null; maxScore: number | null; detail: string | null; performedAt: string }[] | null }
export interface Mood { id: string; score: number; positive: boolean; at: string }
export interface EmEvent { id: string; memberId: string; status: 'countdown' | 'active' | 'cancelled' | 'resolved'; tier: 'suspect' | 'urgent'; trigger: 'manual' | 'fall' | 'voice'; escalateAt: string | null; activatedAt: string | null; endedAt: string | null; timeline: { at: string; type: string; detail: string | null }[]; recipients: { name: string; deliveryStatus: string }[] }
export interface LatestItem { metric: string; variant?: string | null; value: number; value2?: number | null; unit: string; measuredAt: string; source: string; stale?: boolean }
export interface Provider { id: string; name: string; address?: string | null; phone?: string | null; departments?: string[]; distanceKm?: number | null }

const m = (id = 'me') => `/members/${id}`
export const companion = {
  devices: async () => (await api.get<{ items: Device[] }>('/devices')).items,
  pair: (serial: string, name?: string) => api.postKeyed<Device>('/devices/pairings', { serial, model: 'puso-band-v0', ...(name ? { name } : {}) }),
  unpair: (id: string) => api.del(`/devices/${id}/assignment`),
  latest: async (id = 'me') => (await api.get<{ items: LatestItem[]; lastSyncAt?: string | null }>(`${m(id)}/vitals/latest`)).items,
  ecgs: async (id = 'me') => (await api.get<{ items: EcgItem[] }>(`${m(id)}/ecg-recordings`)).items,
  ecg: (rid: string) => api.get<EcgItem>(`/ecg-recordings/${rid}`),
  worklist: async () => (await api.get<{ items: WorklistItem[] }>('/ecg-review/worklist')).items,
  review: (rid: string, conclusion: EcgReview['conclusion'], note?: string) => api.post<EcgItem>(`/ecg-recordings/${rid}/review`, { conclusion, ...(note ? { note } : {}) }),
  wallet: () => api.get<Wallet>('/me/wallet'),
  quiz: () => api.get<QuizInfo>('/first-aid/quiz'),
  attempt: (level: number, answers: number[]) => api.postKeyed<QuizResult>('/me/quiz-attempts', { level, answers }),
  rewards: async () => (await api.get<{ items: Reward[] }>('/rewards')).items,
  redeem: (rewardId: string) => api.postKeyed<{ balance: number }>('/me/reward-redemptions', { rewardId }),
  services: async () => (await api.get<{ items: ServiceItem[] }>('/services')).items,
  orders: async () => (await api.get<{ items: ServiceOrder[] }>('/me/service-orders')).items,
  order: (serviceId: string, note?: string) => api.postKeyed<ServiceOrder>('/me/service-orders', { serviceId, ...(note ? { note } : {}) }),
  workouts: (id = 'me') => api.get<Workouts>(`${m(id)}/workouts`),
  addWorkout: (body: { activity: Workout['activity']; startedAt: string; endedAt: string; source: 'gps' | 'manual'; track?: { t: string; lat: number; lng: number }[] }) => api.postKeyed<Workout>(`${m()}/workouts`, body),
  recovery: (id = 'me') => api.get<Recovery>(`${m(id)}/recovery`),
  logRecovery: (body: { kind: 'task' | 'speech' | 'cognitive'; taskId?: string; score?: number; maxScore?: number; detail?: string }) => api.postKeyed(`${m()}/recovery-activities`, { ...body, performedAt: new Date().toISOString() }),
  moods: async () => (await api.get<{ items: Mood[]; source: string }>(`${m()}/mood-screenings`)),
  phq2: (answers: [number, number]) => api.postKeyed<Mood & { source: string }>(`${m()}/mood-screenings`, { instrument: 'phq2', answers }),
  grant: async (purpose: string) => {
    const c = (await api.get<{ items: { purpose: string; textVersion: string }[] }>('/me/consents')).items.find((x) => x.purpose === purpose)
    await api.put(`/me/consents/${purpose}`, { granted: true, textVersion: c?.textVersion ?? '0', source: 'settings' })
  },
  emCurrent: async (): Promise<EmEvent | null> => { try { return await api.get<EmEvent>('/emergency/events/current') } catch (e) { if ((e as { status?: number }).status === 404) return null; throw e } },
  emStart: async (trigger: 'manual' | 'fall' | 'voice') => { const e = await api.postKeyed<EmEvent>('/emergency/events', { trigger, countdownSeconds: 0 }); return api.postKeyed<EmEvent>(`/emergency/events/${e.id}/activate`, {}) },
  emCancel: (id: string) => api.post<EmEvent>(`/emergency/events/${id}/cancel`),
  emEscalate: (id: string) => api.post<EmEvent>(`/emergency/events/${id}/escalate`),
  emResolve: (id: string) => api.post<EmEvent>(`/emergency/events/${id}/resolve`, { outcome: 'safe' }),
  providers: async () => (await api.get<{ items: Provider[] }>('/providers')).items,
}

/* ───────── Phase 45 ecosystem (Bếp, CareLoop, Tập, Hội đồng AI) ───────── */
export interface Totals { kcal: number; protein: number; carb: number; fat: number; sodiumMg: number; sugarG: number }
export interface Food { id: string; name: string; aliases: string[]; portion: string; grams: number; kcal: number; proteinG: number; carbG: number; fatG: number; sodiumMg: number; sugarG: number; tags: string[]; isSample: boolean; sourceNote: string | null }
export interface MealDay { date: string; meals: { id: string; eatenAt: string; label: string; totals: Totals; source: string }[]; totals: Totals; targets: { energy: number; carbG: [number, number]; proteinG: [number, number]; fatG: [number, number]; sodiumMaxMg: number; sugarMaxG: number } | null; targetsMissing: string[]; referral: string[] | null; sources: Record<string, string>; foodDataIsSample: boolean }
export interface ExResult { id: string; exerciseId: string; performedAt: string; reps: number; usedArms: boolean; manual: boolean; peakLeftDeg: number | null; peakRightDeg: number | null; steadi?: { cut: number | null; below: boolean | null } | null; steadiCut?: number | null; steadiBelow?: boolean | null }
export interface LoopSettings { phoneAfterMin: number; familyAfterMin: number; missAfterMin: number; maxDeferMin: number; postWatchMin: number; bpRange: { sysMin: number; sysMax: number; doctorName: string; source: 'doctor_instruction' } | null; isDefault?: boolean }
export interface LoopDose { id: string; scheduledFor: string; status: 'scheduled' | 'taken' | 'skipped' | 'missed'; takenAt: string | null; medication: string; doseText: string | null; attestations: { role: string; at: string; by: string }[] }
export interface Careloop { date: string; settings: LoopSettings; doses: LoopDose[]; note: string }
export interface Council { id: string; status: 'pending' | 'approved' | 'edited' | 'rejected'; periodStart: string; periodEnd: string; createdAt: string; message: string | null; doctorNote: string | null; decidedAt: string | null; findings: { id: string; agent: string; claim: string; evidence: { ref: string; label: string }[]; severity: string }[] | null; dropped: unknown[] | null; proposedAction: { kind: string; text: string } | null }

export const eco = {
  foods: async () => (await api.get<{ items: Food[] }>('/foods')).items,
  mealDay: (id = 'me') => api.get<MealDay>(`${m(id)}/meal-logs`),
  addMeal: (body: { sentence: string } | { items: { foodId: string; qty: number }[] }, source: 'text' | 'voice' | 'pick') => api.postKeyed(`${m()}/meal-logs`, { eatenAt: new Date().toISOString(), source, ...body }),
  exercises: async (id = 'me') => (await api.get<{ items: ExResult[]; source: string }>(`${m(id)}/exercise-results`)),
  addExercise: (body: { exerciseId: string; reps: number; usedArms: boolean; manual: boolean; peakLeftDeg?: number; peakRightDeg?: number }) => api.postKeyed<ExResult>(`${m()}/exercise-results`, { ...body, performedAt: new Date().toISOString() }),
  careloop: (id = 'me') => api.get<Careloop>(`${m(id)}/careloop`),
  putSettings: (s: LoopSettings) => api.put<LoopSettings>(`${m()}/careloop/settings`, { phoneAfterMin: s.phoneAfterMin, familyAfterMin: s.familyAfterMin, missAfterMin: s.missAfterMin, maxDeferMin: s.maxDeferMin, postWatchMin: s.postWatchMin, bpRange: s.bpRange }),
  attest: (doseId: string, role: 'caregiver' | 'family') => api.postKeyed(`/dose-events/${doseId}/attestations`, { role }),
  councils: async (id = 'me') => (await api.get<{ items: Council[] }>(`${m(id)}/council-reviews`)).items,
  requestCouncil: (id = 'me') => api.postKeyed<Council>(`${m(id)}/council-reviews`, {}),
  decide: (reviewId: string, body: { decision: 'approved' | 'edited' | 'rejected'; finalText?: string; doctorNote?: string }) => api.post<Council>(`/council-reviews/${reviewId}/decision`, body),
}
