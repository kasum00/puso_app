import { z } from 'zod'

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
