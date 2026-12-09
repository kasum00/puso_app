import fs from 'node:fs'
import path from 'node:path'
import { PRESETS, PRESET_IDS, RESOURCES, SCOPES, isScope } from '../../src/modules/access/scopes'
import { AccessRequestApproveSchema, DataRequestResponseSchema, GrantUpdateSchema, IdParamSchema, MemberParamSchema, PresetApplySchema } from '../../src/modules/access/schemas'

const SRC = path.join(__dirname, '..', '..', 'src')
const read = (p: string) => fs.readFileSync(path.join(SRC, p), 'utf8')
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))

describe('scopes and presets', () => {
  it('has exactly the thirteen documented scopes and no wildcard', () => {
    expect([...SCOPES].sort()).toEqual(['alerts', 'appointments', 'care_requests', 'contact', 'device', 'insights', 'lifestyle', 'lifestyle_sensitive', 'meds', 'records', 'sos', 'summary', 'vitals'])
    expect(isScope('*')).toBe(false)
    expect(isScope('all')).toBe(false)
    expect(isScope('')).toBe(false)
    expect(isScope(undefined)).toBe(false)
  })

  it('every preset is a subset of the scopes, `full` is every scope EXCEPT `lifestyle` (BD-95: granted explicitly, in no preset), and the table is immutable', () => {
    for (const id of PRESET_IDS) expect(PRESETS[id].every(isScope)).toBe(true)
    expect([...PRESETS.full].sort()).toEqual([...SCOPES].filter((x) => x !== 'lifestyle' && x !== 'lifestyle_sensitive' && x !== 'care_requests').sort())
    for (const id of PRESET_IDS) { expect(PRESETS[id]).not.toContain('lifestyle'); expect(PRESETS[id]).not.toContain('lifestyle_sensitive'); expect(PRESETS[id]).not.toContain('care_requests') }
    expect(PRESETS.emergency).toEqual(['sos', 'contact'])
    expect(Object.isFrozen(PRESETS)).toBe(true)
  })

  it('the SQL CHECK constraints list the same scopes and presets as the code', () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'prisma', 'migrations', '20261206000100_access_family', 'migration.sql'), 'utf8')
    const sql32 = fs.readFileSync(path.join(__dirname, '..', '..', 'prisma', 'migrations', '20261213000000_lifestyle_foundation', 'migration.sql'), 'utf8')
    const sql34 = fs.readFileSync(path.join(__dirname, '..', '..', 'prisma', 'migrations', '20261215000000_lifestyle_sensitive', 'migration.sql'), 'utf8')
    const sql35 = fs.readFileSync(path.join(__dirname, '..', '..', 'prisma', 'migrations', '20261216000000_social_care_tasks', 'migration.sql'), 'utf8')
    for (const s of SCOPES) expect(sql + sql32 + sql34 + sql35).toContain(`'${s}'`)
    expect(sql35).toContain("'care_requests'") // the Phase 35 migration widens the three scope CHECKs again
    expect(sql34).toContain("'lifestyle_sensitive'") // the Phase 34 migration widens the three scope CHECKs again
    expect(sql32).toContain("'lifestyle'") // the Phase 32 migration widens the three scope CHECKs
    for (const p of PRESET_IDS) expect(sql).toContain(`'${p}'`)
  })

  it('every protected resource maps to a known scope', () => {
    for (const r of Object.values(RESOURCES)) expect(isScope(r.scope)).toBe(true)
  })
})

describe('policy source invariants', () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '')
  const policy = strip(read('modules/access/policy.ts'))

  it('decisions never read the preset table: a changed preset cannot widen an existing grant', () => {
    expect(policy).not.toMatch(/PRESETS/)
  })

  it('decisions never use a cache or the token: PostgreSQL is read on every call', () => {
    expect(policy).not.toMatch(/\bcache\b|new Map\(|redis\.(get|set)|jwt|principal/i)
  })

  it('every policy query is parameterised (no string-built SQL)', () => {
    expect(policy).not.toMatch(/\$queryRawUnsafe|\$executeRawUnsafe/)
    for (const f of walk('modules/access')) expect(read(f)).not.toMatch(/\$queryRawUnsafe|\$executeRawUnsafe/)
  })
})

describe('policy enforcement points', () => {
  it('every route on `members/:memberId` is served by code that calls the policy before reading data', () => {
    const controllers = walk('modules').filter((f) => f.endsWith('.controller.ts'))
    const memberRoutes = controllers.filter((f) => /@Controller\(\s*'members\/:memberId'/.test(read(f)) || /@(Get|Post|Put|Patch|Delete)\(\s*'members\/:memberId/.test(read(f)))
    expect(memberRoutes.length).toBeGreaterThan(0)
    for (const f of memberRoutes) {
      const dir = path.dirname(f)
      const services = walk(dir).filter((g) => g.endsWith('.service.ts')).map(read).join('\n')
      // The controller never talks to the database itself…
      expect(read(f)).not.toMatch(/PrismaService|\$queryRaw|\.findMany\(|\.findFirst\(|\.findUnique\(/)
      // …and the service it calls authorizes (or resolves access through the policy).
      expect(services).toMatch(/policy\.(authorize|effectiveAccess|decide)\(/)
    }
  })

  it('member-read services authorize BEFORE the first read of the subject’s data', () => {
    const svc = read('modules/health-profile/health-profile.service.ts')
    const body = svc.slice(svc.indexOf('async readMember'))
    expect(body.indexOf('policy.authorize')).toBeGreaterThan(-1)
    expect(body.indexOf('policy.authorize')).toBeLessThan(body.indexOf('getProfile(subjectId'))
    expect(body.indexOf('policy.authorize')).toBeLessThan(body.indexOf('getHistory(subjectId'))
  })

  it('no controller takes the caller identity from the request body, query or headers', () => {
    for (const f of walk('modules').filter((g) => g.endsWith('.controller.ts'))) {
      const src = read(f)
      expect(src).not.toMatch(/@Headers\(|req\.(body|query)\.(userId|actor|memberId)|x-user/i)
    }
  })
})

describe('request schemas', () => {
  it('path ids: `me` or a uuid-shaped string; nothing else', () => {
    expect(MemberParamSchema.safeParse('me').success).toBe(true)
    expect(MemberParamSchema.safeParse('11111111-1111-4111-8111-111111111111').success).toBe(true)
    expect(MemberParamSchema.safeParse('ME').success).toBe(false)
    expect(MemberParamSchema.safeParse("1' OR '1'='1").success).toBe(false)
    expect(MemberParamSchema.safeParse('../etc/passwd').success).toBe(false)
    expect(IdParamSchema.safeParse('me').success).toBe(false)
  })

  it('bodies are strict: unknown or privileged fields are rejected', () => {
    expect(GrantUpdateSchema.safeParse({ scopes: ['vitals'] }).success).toBe(true)
    expect(GrantUpdateSchema.safeParse({ scopes: ['vitals'], grantedBy: 'x' }).success).toBe(false)
    expect(GrantUpdateSchema.safeParse({ scopes: ['vitals'], subjectUserId: 'x' }).success).toBe(false)
    expect(GrantUpdateSchema.safeParse({ scopes: ['*'] }).success).toBe(false)
    expect(PresetApplySchema.safeParse({ preset: 'full', scopes: ['sos'] }).success).toBe(false)
    expect(AccessRequestApproveSchema.safeParse({ level: 'read_write' }).success).toBe(false)
    expect(DataRequestResponseSchema.safeParse({ decision: 'approve', providerId: 'x' }).success).toBe(false)
    expect(DataRequestResponseSchema.safeParse({ decision: 'maybe' }).success).toBe(false)
  })
})
