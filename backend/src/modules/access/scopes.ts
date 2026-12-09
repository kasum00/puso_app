/** The eleven data scopes (frontend `SCOPES`, AUTHORIZATION_MATRIX §1). No wildcard exists. */
export const SCOPES = ['summary', 'vitals', 'insights', 'alerts', 'meds', 'appointments', 'records', 'sos', 'device', 'contact', 'lifestyle', 'lifestyle_sensitive', 'care_requests'] as const
export type Scope = (typeof SCOPES)[number]
export const isScope = (v: unknown): v is Scope => typeof v === 'string' && (SCOPES as readonly string[]).includes(v)

export const PRESET_IDS = ['full', 'summary', 'alerts', 'emergency', 'appointments'] as const
export type PresetId = (typeof PRESET_IDS)[number]

/**
 * Preset definitions (frontend `PRESETS`). A preset is only a shortcut for choosing scopes: applying
 * one copies these scopes into explicit grant rows (snapshot, BD-39). The rows never refer back to
 * this table, so editing it changes what FUTURE applications grant and nothing that already exists.
 */
export const PRESETS: Readonly<Record<PresetId, readonly Scope[]>> = Object.freeze({
  // `lifestyle`, `lifestyle_sensitive` and `care_requests` are in NO preset (BD-95, BD-102): granted explicitly, person by person.
  full: SCOPES.filter((s) => s !== 'lifestyle' && s !== 'lifestyle_sensitive' && s !== 'care_requests'),
  summary: ['summary', 'alerts', 'sos', 'contact', 'device'],
  alerts: ['alerts', 'sos', 'contact'],
  emergency: ['sos', 'contact'],
  appointments: ['summary', 'appointments', 'meds', 'contact'],
})

export type AccessLevel = 'read' | 'read_write'
export type PolicyAction = 'read' | 'write'

/**
 * What each protected resource needs. A resource that is not listed here is DENIED (default deny):
 * later modules register theirs when they ship an endpoint.
 *
 * `granteeWrite` says whether a relative holding a `read_write` grant may WRITE this resource. It is
 * `false` everywhere: no operation on another member's data is written yet (BD-11 is open), so a
 * `read_write` grant is stored and evaluated but authorizes no write. A resource may only flip this
 * to `true` together with an implemented, tested write path.
 */
export const RESOURCES = {
  health_profile: { scope: 'vitals', category: 'health_profile', granteeWrite: false },
  medical_history: { scope: 'records', category: 'medical_history', granteeWrite: false },
  // Phase 22. The `vitals` scope covers measurements only: it never opens medical history or records.
  measurement: { scope: 'vitals', category: 'measurement', granteeWrite: false },
  vitals_latest: { scope: 'vitals', category: 'latest_values', granteeWrite: false },
  vital_series: { scope: 'vitals', category: 'time_series', granteeWrite: false },
  baseline: { scope: 'vitals', category: 'personal_baseline', granteeWrite: false },
  // Phase 24. Writes on these are the subject's own act (granteeWrite=false everywhere, BD-46).
  alert: { scope: 'alerts', category: 'alert', granteeWrite: false },
  sos_event: { scope: 'sos', category: 'emergency_event', granteeWrite: false },
  medical_card: { scope: 'sos', category: 'medical_card', granteeWrite: false },
  // Phase 25. A read grant lets a relative READ; nobody but the subject writes (BD-46 / BD-58): not even with `read_write`, because no
  // approved operation lets a relative record a dose, add a medication or upload a document for someone else.
  medication: { scope: 'meds', category: 'medication', granteeWrite: false },
  dose_event: { scope: 'meds', category: 'dose_event', granteeWrite: false },
  medication_adherence: { scope: 'meds', category: 'adherence', granteeWrite: false },
  health_record: { scope: 'records', category: 'health_record', granteeWrite: false },
  record_file: { scope: 'records', category: 'record_file', granteeWrite: false },
  // Phase 26. Appointments, goals and programme progress are read by relatives with the matching scope; only the subject writes (BD-46).
  appointment: { scope: 'appointments', category: 'appointment', granteeWrite: false },
  appointment_followup: { scope: 'appointments', category: 'appointment_followup', granteeWrite: false },
  goal: { scope: 'summary', category: 'goal', granteeWrite: false },
  program_enrollment: { scope: 'summary', category: 'program_enrollment', granteeWrite: false },
  // Phase 27. Using somebody's data as assistant context needs `insights` (+ `vitals` for the data itself); the subject's `ai_analysis` consent is checked on top.
  ai_assistant: { scope: 'insights', category: 'ai_context', granteeWrite: false },
  insight: { scope: 'insights', category: 'insight', granteeWrite: false },
  // Phase 28. Risk assessments need `insights` (+ `vitals` for the data behind them); the subject's `ai_analysis` consent is checked on top.
  risk_assessment: { scope: 'insights', category: 'risk_assessment', granteeWrite: false },
  // Phase 32. Self-reported lifestyle entries: relatives read with `lifestyle`; only the subject writes (BD-46 / BD-96).
  lifestyle_entry: { scope: 'lifestyle', category: 'lifestyle_entry', granteeWrite: false },
  // Phase 34. Stress and substance entries: `lifestyle` does NOT open them; only the subject writes.
  lifestyle_sensitive_entry: { scope: 'lifestyle_sensitive', category: 'lifestyle_sensitive_entry', granteeWrite: false },
  // Phase 35. `care_requests` = permission to ASK the subject (a care task or a nudge). It is NOT a write on the subject's data and NOT implied by any read scope (BD-102):
  // `granteeWrite` stays false; the requester never writes anything of the subject — the subject answers a request with a fixed choice.
  care_request: { scope: 'care_requests', category: 'care_request', granteeWrite: false },
} as const satisfies Record<string, { scope: Scope; category: string; granteeWrite: boolean }>
export type ResourceType = keyof typeof RESOURCES
