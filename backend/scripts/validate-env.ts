/**
 * Environment and secret validation for a target (Phase 31). Variable NAMES and rules only — never values.
 *   npm run ops:validate-env -- [file] [--target development|staging|production]
 * Runs the application's own `loadEnv` (so it can never disagree with the process that will start) plus deployment checks the
 * schema cannot express: placeholder secrets, transport security, runtime credentials that are too powerful. Exit 1 on any problem.
 */
import fs from 'node:fs'
import { loadEnv } from '../src/config/env'

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of text.split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l); if (m) out[m[1] as string] = (m[2] as string).replace(/^"|"$/g, '') }
  return out
}

const PLACEHOLDER = /change-?me|example|password|secret123|todo|xxxx/i
const SECRET_VARS = ['OTP_PEPPER', 'LOG_HASH_PEPPER', 'REFRESH_DERIVATION_KEY', 'S3_SECRET_ACCESS_KEY', 'RISK_ENGINE_TOKEN', 'JWT_SIGNING_KEYS'] as const

export function validateEnv(source: Record<string, string>, target: 'development' | 'staging' | 'production'): string[] {
  const problems: string[] = []
  const env = { ...source, NODE_ENV: target }
  try { loadEnv(env as NodeJS.ProcessEnv) } catch (e) { problems.push(...(e as Error).message.replace(/^Invalid environment configuration: /, '').split('; ')) }
  if (target === 'development') return problems
  for (const v of SECRET_VARS) if (env[v as keyof typeof env] && PLACEHOLDER.test(env[v as keyof typeof env] as string)) problems.push(`${v}: looks like a placeholder`)
  const tls = (name: string, v: string | undefined) => { if (v && !/^https:\/\//.test(v) && !/^redis(s)?:\/\/.*/.test(name)) problems.push(`${name}: must be https:// in ${target}`) }
  tls('APP_ORIGIN', source.APP_ORIGIN); tls('S3_ENDPOINT', source.S3_ENDPOINT)
  if (source.MIGRATION_DATABASE_URL) problems.push('MIGRATION_DATABASE_URL: the migrator credential must not be present in the runtime environment (use the migrate job)')
  if (source.DATABASE_URL && !/^postgresql:\/\/puso_app[:@]/.test(source.DATABASE_URL)) problems.push('DATABASE_URL: the runtime must connect as the least-privilege role puso_app')
  if (source.DATABASE_URL && /sslmode=disable/.test(source.DATABASE_URL)) problems.push('DATABASE_URL: sslmode=disable is not allowed')
  if (source.LOG_PRETTY === 'true') problems.push('LOG_PRETTY: must be false (structured, redacted logs)')
  if (source.LOG_LEVEL === 'debug' || source.LOG_LEVEL === 'trace') problems.push('LOG_LEVEL: debug/trace is not allowed')
  for (const v of ['PURGE_NOTIFICATIONS_ENABLED', 'PURGE_AI_CONVERSATIONS_ENABLED', 'PURGE_EMERGENCY_LOCATIONS_ENABLED']) if (source[v] === 'true') problems.push(`${v}: irreversible deletion needs an approved retention decision (docs/backend/RETENTION_POLICY.md) — record the approval before enabling`)
  return problems
}

if (require.main === module) {
  const args = process.argv.slice(2)
  const ti = args.indexOf('--target')
  const target = (ti >= 0 ? args[ti + 1] : 'development') as 'development' | 'staging' | 'production'
  const file = args.find((a, i) => !a.startsWith('--') && i !== ti + 1)
  if (!['development', 'staging', 'production'].includes(target)) { process.stderr.write('target must be development|staging|production\n'); process.exit(2) }
  const src = file ? parseEnvFile(fs.readFileSync(file, 'utf8')) : (process.env as Record<string, string>)
  const problems = validateEnv(src, target)
  if (problems.length) { process.stderr.write(`environment NOT valid for ${target}:\n - ${problems.join('\n - ')}\n`); process.exit(1) }
  process.stdout.write(`environment valid for ${target}\n`)
}
