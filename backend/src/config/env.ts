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
  /** HMAC key for OTP codes. */
  OTP_PEPPER: z.string().min(32),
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
}).superRefine((env, ctx) => {
  if (env.HEALTH_INGEST_FIXTURE_MODE && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['HEALTH_INGEST_FIXTURE_MODE'], message: 'fixture ingestion has no device authentication and is allowed only in development/test' })
  }
  if (env.SMS_PROVIDER === 'log' && (env.NODE_ENV === 'staging' || env.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'the log adapter delivers nothing and is allowed only in development/test; no real SMS provider is integrated yet' })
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
