import { z } from 'zod'

/** Ed25519 private JWKs used to sign access tokens. First key signs; every key verifies (rotation). */
const SigningKeySchema = z.object({
  kty: z.literal('OKP'),
  crv: z.literal('Ed25519'),
  kid: z.string().regex(/^[A-Za-z0-9_-]{4,64}$/),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  d: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
})
export type SigningKey = z.infer<typeof SigningKeySchema>

const SigningKeysSchema = z
  .string()
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown
    } catch {
      ctx.addIssue({ code: 'custom', message: 'must be JSON {"keys":[...]} (see scripts/generate-jwt-key.js)' })
      return z.NEVER
    }
  })
  .pipe(z.object({ keys: z.array(SigningKeySchema).min(1).max(5) }))
  .refine((v) => new Set(v.keys.map((k) => k.kid)).size === v.keys.length, 'kid values must be unique')

/**
 * Environment configuration, validated once at startup.
 * Missing or malformed variables stop the process (SECURITY_ARCHITECTURE §4).
 */
/** Loopback, RFC1918, single-label (compose/k8s service) and *.internal/*.local hosts: the private network the risk engine must live in. */
export function isPrivateHost(h: string): boolean {
  const host = h.replace(/^[|]$/g, '').toLowerCase()
  return host === 'localhost' || host === '::1' || /^127./.test(host) || /^10./.test(host) || /^192.168./.test(host) || /^172.(1[6-9]|2d|3[01])./.test(host) || !host.includes('.') || /.(internal|local|localhost)$/.test(host)
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Human-readable logs for local `npm run start:dev` only (pino-pretty is a dev dependency). */
  LOG_PRETTY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().startsWith('redis://'),
  IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  OUTBOX_POLL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  /** BullMQ key prefix. Separate prefixes isolate environments (and parallel test workers) sharing one Redis. */
  QUEUE_PREFIX: z.string().regex(/^[a-z0-9-]{1,32}$/).default('bull'),
  // --- Phase 19: authentication (SECURITY_ARCHITECTURE §1, §4) ---
  JWT_SIGNING_KEYS: SigningKeysSchema,
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(30),
  /** Recovery window for the immediately previous refresh token (BD-85). 0 disables recovery (strict reuse detection). */
  REFRESH_GRACE_SECONDS: z.coerce.number().int().min(0).max(10).default(3),
  /** HMAC key for OTP codes. */
  OTP_PEPPER: z.string().min(32),
  /** Phase 30: dedicated key for deriving refresh-token successors (BD-85). Optional in development/test (falls back to an HKDF of OTP_PEPPER); REQUIRED and distinct in staging/production. */
  REFRESH_DERIVATION_KEY: z.string().min(32).optional(),
  /** HMAC key for IP / identifier hashes written to logs, audit and rate-limit keys. */
  LOG_HASH_PEPPER: z.string().min(32),
  /** Only the development log adapter exists; no real SMS provider is integrated yet. */
  SMS_PROVIDER: z.enum(['log']).default('log'),
  /** SMS delivery attempts per message (worker) and the first retry delay (exponential backoff). */
  SMS_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  SMS_RETRY_BACKOFF_MS: z.coerce.number().int().min(10).max(60_000).default(2000),
  /**
   * Phase 22. Real device identity is Phase 23. Until then the batch-ingest endpoint is an isolated test
   * mechanism: it answers DEVICE_NOT_ASSIGNED unless this is true, and it can never be true in
   * staging/production (see superRefine).
   */
  HEALTH_INGEST_FIXTURE_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Minimum distinct days with data before a personal baseline is `sufficient`. Unset = the clinical owner has not set it (BD-48): baselines report `not_available`. */
  HEALTH_BASELINE_MIN_DAYS: z.string().regex(/^\d{1,2}$/).optional().transform((v) => (v === undefined ? undefined : Number(v))).pipe(z.number().int().min(1).max(28).optional()),
  // --- Phase 25: object storage, antivirus, medications ---
  // Unset S3_ENDPOINT = the files feature is OFF and answers 503 STORAGE_UNAVAILABLE (truthful), nothing is simulated.
  S3_ENDPOINT: z.string().url().optional(),
  /** Host used inside presigned URLs when the browser reaches the store differently from the server. */
  S3_PUBLIC_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().min(1).max(32).default('us-east-1'),
  S3_BUCKET_RECORDS: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,62}$/).default('puso-records'),
  S3_ACCESS_KEY_ID: z.string().min(3).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(8).optional(),
  CLAMAV_HOST: z.string().min(1).optional(),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  FILE_UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  FILE_DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(10).max(300).default(60),
  /** How long after initiating an upload a record may still adopt it. */
  FILE_COMPLETE_WINDOW_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  FILE_SCAN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  /** A file stuck in `scanning` longer than this is returned to `pending_scan` (worker crash recovery). */
  FILE_SCAN_LEASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  /** Temporary uploads never adopted by a record are cleaned up after this long (NOT a medical-record retention period). */
  FILE_ABANDONED_UPLOAD_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  /** Total bytes one data owner may hold in files (pending + stored, not deleted). Phase 31 resource limit; 1 GiB until product sets a quota. */
  FILE_USER_QUOTA_BYTES: z.coerce.number().int().min(15 * 1024 * 1024).max(100 * 1024 ** 3).default(1024 ** 3),
  FILE_PENDING_UPLOADS_PER_HOUR: z.coerce.number().int().min(1).max(200).default(20),
  /** Product parameters pending owner confirmation (DATABASE_DESIGN §3.11): a dose is marked `missed` this long after it was due. */
  MEDICATION_MISSED_AFTER_MINUTES: z.coerce.number().int().min(10).max(1440).default(120),
  /** A dose may be confirmed this long BEFORE it is due. */
  MEDICATION_EARLY_CONFIRM_MINUTES: z.coerce.number().int().min(0).max(720).default(60),
  MEDICATION_GENERATE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  MEDICATION_REMINDERS: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  // BD-57 (Phase 25 review of Phase 24): product proposals, NOT approved policy. The read window is configuration; the two retention periods only
  // take effect when the matching PURGE_*_ENABLED switch is turned on, which nobody does until legal/retention requirements are approved.
  EMERGENCY_READ_WINDOW_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(180),
  EMERGENCY_LOCATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  PURGE_NOTIFICATIONS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  PURGE_EMERGENCY_LOCATIONS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Phase 26. Synthetic directory/program rows (source = 'synthetic_fixture') are invisible unless this is on; it is refused in staging/production.
  CATALOG_FIXTURE_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Public base of the report share link returned once at creation (e.g. https://app.example/api/v1). Unset: a path relative to the API root.
  REPORT_SHARE_BASE_URL: z.string().url().optional(),
  // Phase 27. `none` = no LLM: the assistant answers 503 AI_UNAVAILABLE (truthful). `test_deterministic` is a canned test adapter, NOT AI inference: refused in staging/production.
  LLM_PROVIDER: z.enum(['none', 'test_deterministic']).default('none'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(20_000),
  // Personal health data may leave the process only after the legal assessment (L2/L3) is done and this is switched on deliberately. No external adapter exists yet.
  AI_EXTERNAL_TRANSMISSION_APPROVED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Automatic purge of expired assistant conversations is OFF until a retention policy is approved (BD-73). Expired conversations are unreadable (404) regardless of this job; the owner's DELETE always works.
  PURGE_AI_CONVERSATIONS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Phase 28. `none` (default) = no risk engine: the risk assessment is `not_available`. `fastapi` = the private FastAPI risk service (RISK_ENGINE_URL); it is only ever asked about an APPROVED model version.
  RISK_ENGINE_PROVIDER: z.enum(['none', 'fastapi']).default('none'),
  RISK_ENGINE_URL: z.string().url().optional(),
  RISK_ENGINE_TOKEN: z.string().min(16).optional(),
  RISK_ENGINE_TIMEOUT_MS: z.coerce.number().int().min(500).max(5_000).default(5_000),
}).superRefine((env, ctx) => {
  if (env.RISK_ENGINE_PROVIDER === 'fastapi') {
    if (!env.RISK_ENGINE_URL || !env.RISK_ENGINE_TOKEN) ctx.addIssue({ code: 'custom', path: ['RISK_ENGINE_URL'], message: 'RISK_ENGINE_PROVIDER=fastapi requires RISK_ENGINE_URL and RISK_ENGINE_TOKEN' })
    else if (!isPrivateHost(new URL(env.RISK_ENGINE_URL).hostname) && !env.AI_EXTERNAL_TRANSMISSION_APPROVED) {
      ctx.addIssue({ code: 'custom', path: ['RISK_ENGINE_URL'], message: 'health features may only go to a private-network host unless AI_EXTERNAL_TRANSMISSION_APPROVED (legal assessment L2/L3)' })
    }
  }
  if (env.S3_ENDPOINT && (!env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY)) {
    ctx.addIssue({ code: 'custom', path: ['S3_ACCESS_KEY_ID'], message: 'S3_ENDPOINT requires S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY' })
  }
  if (env.HEALTH_INGEST_FIXTURE_MODE && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['HEALTH_INGEST_FIXTURE_MODE'], message: 'fixture ingestion has no device authentication and is allowed only in development/test' })
  }
  if (env.CATALOG_FIXTURE_MODE && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['CATALOG_FIXTURE_MODE'], message: 'synthetic directory/program fixtures are allowed only in development/test' })
  }
  if (env.LLM_PROVIDER === 'test_deterministic' && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['LLM_PROVIDER'], message: 'the deterministic adapter returns canned text, not AI inference; it is allowed only in development/test' })
  }
  if (env.SMS_PROVIDER === 'log' && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'the log adapter delivers nothing and is allowed only in development/test; no real SMS provider is integrated yet' })
  }
  if ((env.NODE_ENV === 'staging' || env.NODE_ENV === 'production') && !env.REFRESH_DERIVATION_KEY) {
    ctx.addIssue({ code: 'custom', path: ['REFRESH_DERIVATION_KEY'], message: 'required in staging/production (key separation from OTP_PEPPER)' })
  }
  if (env.REFRESH_DERIVATION_KEY && [env.OTP_PEPPER, env.LOG_HASH_PEPPER].includes(env.REFRESH_DERIVATION_KEY)) {
    ctx.addIssue({ code: 'custom', path: ['REFRESH_DERIVATION_KEY'], message: 'must differ from OTP_PEPPER and LOG_HASH_PEPPER' })
  }
  if (env.OTP_PEPPER === env.LOG_HASH_PEPPER) {
    ctx.addIssue({ code: 'custom', path: ['LOG_HASH_PEPPER'], message: 'must differ from OTP_PEPPER' })
  }
})

export type Env = z.infer<typeof EnvSchema>

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source)
  if (!parsed.success) {
    // Print variable names and problems only — never values.
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid environment configuration: ${problems}`)
  }
  return parsed.data
}

export const ENV = Symbol('ENV')
