/** The ten data scopes (frontend `SCOPES`, AUTHORIZATION_MATRIX §1). No wildcard exists. */
export const SCOPES = ['summary', 'vitals', 'insights', 'alerts', 'meds', 'appointments', 'records', 'sos', 'device', 'contact'] as const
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
  full: SCOPES,
  summary: ['summary', 'alerts', 'sos', 'contact', 'device'],
  alerts: ['alerts', 'sos', 'contact'],
  emergency: ['sos', 'contact'],
  appointments: ['summary', 'appointments', 'meds', 'contact'],
})

export type AccessLevel = 'read' | 'read_write'
export type PolicyAction = 'read' | 'write'

/**
 * What each protected resource needs. A resource that is not listed here is DENIED (default deny):
 * Phase 22+ modules register theirs when they ship an endpoint.
 */
export const RESOURCES = {
  health_profile: { scope: 'vitals', category: 'health_profile' },
  medical_history: { scope: 'records', category: 'medical_history' },
} as const satisfies Record<string, { scope: Scope; category: string }>
export type ResourceType = keyof typeof RESOURCES
