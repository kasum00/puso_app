import { z, type ZodType } from 'zod'
import { ACCESS_REQUEST_BODIES } from '../modules/access'
import { ALERT_REQUEST_BODIES } from '../modules/alerts'
import { AUTH_REQUEST_BODIES } from '../modules/auth'
import { CONSENT_REQUEST_BODIES } from '../modules/consent'
import { EMERGENCY_REQUEST_BODIES } from '../modules/emergency'
import { NOTIFICATION_REQUEST_BODIES } from '../modules/notifications'
import { HEALTH_REQUEST_BODIES } from '../modules/health-data'
import { HEALTH_PROFILE_REQUEST_BODIES } from '../modules/health-profile'
import { MEDICATION_REQUEST_BODIES } from '../modules/medications'
import { AI_REQUEST_BODIES } from '../modules/ai'
import { APPOINTMENT_REQUEST_BODIES } from '../modules/appointments'
import { CARE_REQUEST_BODIES } from '../modules/care'
import { LIFESTYLE_REQUEST_BODIES } from '../modules/lifestyle'
import { PROGRAM_REQUEST_BODIES } from '../modules/programs'
import { RECORD_REQUEST_BODIES } from '../modules/records'
import { REPORT_REQUEST_BODIES } from '../modules/reports'
import { USERS_REQUEST_BODIES } from '../modules/users'

/** Every request body the API accepts, by its OpenAPI component name. Modules add theirs here. */
export const OPENAPI_REQUEST_BODIES: Record<string, ZodType> = { ...AUTH_REQUEST_BODIES, ...USERS_REQUEST_BODIES, ...HEALTH_PROFILE_REQUEST_BODIES, ...CONSENT_REQUEST_BODIES, ...ACCESS_REQUEST_BODIES, ...HEALTH_REQUEST_BODIES, ...ALERT_REQUEST_BODIES, ...NOTIFICATION_REQUEST_BODIES, ...EMERGENCY_REQUEST_BODIES, ...MEDICATION_REQUEST_BODIES, ...RECORD_REQUEST_BODIES, ...APPOINTMENT_REQUEST_BODIES, ...REPORT_REQUEST_BODIES, ...PROGRAM_REQUEST_BODIES, ...LIFESTYLE_REQUEST_BODIES, ...CARE_REQUEST_BODIES, ...AI_REQUEST_BODIES }

/** JSON Schema (draft 2020-12, as used by OpenAPI 3.1) of what a client may send. */
export function openApiSchemaOf(schema: ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' }) as Record<string, unknown>
  delete json.$schema
  return json
}
