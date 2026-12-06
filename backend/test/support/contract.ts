import fs from 'node:fs'
import path from 'node:path'
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { parse } from 'yaml'

/**
 * Contract verification against docs/backend/openapi.yaml (BD-27, Phase 19.1, H-2).
 * The spec is hand-maintained; this module is what keeps it honest: every HTTP exchange made by the
 * integration tests is checked against it (status documented, content type, response body schema,
 * required headers, and — for successful calls — the request body).
 */
export const OPENAPI_FILE = path.join(__dirname, '..', '..', '..', 'docs', 'backend', 'openapi.yaml')
export const API_PREFIX = '/api/v1'
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

type Json = Record<string, any>

export interface Operation {
  method: string
  /** Spec path template, e.g. `/auth/sessions/{sessionId}`. */
  path: string
  /** Full request path template as served, e.g. `/api/v1/auth/sessions/{sessionId}`. */
  servedPath: string
  regex: RegExp
  id: string
  implemented: boolean
  op: Json
}

export interface Exchange {
  method: string
  url: string
  requestBody: unknown
  status: number
  headers: Record<string, string | string[] | number | undefined>
  body: string
}

export class Contract {
  readonly spec: Json
  readonly operations: Operation[]
  private readonly ajv: Ajv2020
  private readonly cache = new Map<string, ValidateFunction>()

  constructor(file = OPENAPI_FILE) {
    this.spec = parse(fs.readFileSync(file, 'utf8')) as Json
    this.ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: true })
    addFormats(this.ajv)
    this.ajv.addSchema({ $id: 'openapi.json', components: { schemas: this.spec.components.schemas } })
    this.operations = []
    for (const [p, item] of Object.entries(this.spec.paths as Json)) {
      const rootServed = Array.isArray(item.servers) // probes declare their own server (outside /api/v1)
      const servedPath = rootServed ? p : `${API_PREFIX}${p}`
      const regex = new RegExp(`^${servedPath.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{[^}]+\\?\}/g, '[^/]+').replace(/\{[^}]+\}/g, '[^/]+')}$`)
      for (const m of METHODS) {
        const op = item[m]
        if (!op) continue
        this.operations.push({ method: m.toUpperCase(), path: p, servedPath, regex, id: op.operationId, implemented: op['x-implemented'] === true, op })
      }
    }
  }

  get implemented(): Operation[] {
    return this.operations.filter((o) => o.implemented)
  }

  find(method: string, urlPath: string): Operation | undefined {
    // Literal paths win over templated ones (/auth/sessions/revoke-others vs /auth/sessions/{id}).
    const hits = this.operations.filter((o) => o.method === method && o.regex.test(urlPath))
    return hits.find((o) => !o.servedPath.includes('{')) ?? hits[0]
  }

  private resolve(node: Json): Json {
    let n = node
    while (n && typeof n.$ref === 'string') {
      const parts = n.$ref.replace(/^#\//, '').split('/')
      n = parts.reduce((acc: Json, k: string) => acc?.[k], this.spec)
    }
    return n
  }

  private validator(schema: Json): ValidateFunction {
    const key = JSON.stringify(schema)
    let v = this.cache.get(key)
    if (!v) {
      // Refs inside component schemas point at `#/components/...` of the spec document.
      const rebased = JSON.parse(key.replace(/"#\/components\//g, '"openapi.json#/components/')) as Json
      v = this.ajv.compile(rebased)
      this.cache.set(key, v)
    }
    return v
  }

  private check(schema: Json, value: unknown, where: string): string[] {
    const v = this.validator(schema)
    if (v(value)) return []
    return (v.errors ?? []).map((e) => `${where}${e.instancePath || ''} ${e.message ?? 'invalid'}${e.params && 'additionalProperty' in e.params ? ` (${String(e.params.additionalProperty)})` : ''}`)
  }

  /** Returns the operation the exchange belongs to (if implemented) and every contract violation. */
  validate(x: Exchange): { op?: Operation; violations: string[] } {
    const urlPath = x.url.split('?')[0] as string
    const label = `${x.method} ${urlPath} → ${x.status}`
    const ct = String(x.headers['content-type'] ?? '').split(';')[0]?.trim() ?? ''
    const parsed = (): unknown => {
      try {
        return JSON.parse(x.body)
      } catch {
        return Symbol.for('unparseable')
      }
    }
    const op = this.find(x.method, urlPath)
    if (!op || !op.implemented) {
      // Not part of the implemented API: must be the generic problem+json 404 (or 405).
      if (x.status !== 404 && x.status !== 405) return { violations: [`${label}: undocumented route answered ${x.status} (add it to openapi.yaml with x-implemented: true)`] }
      if (ct !== 'application/problem+json') return { violations: [`${label}: unknown-route response must be application/problem+json, got ${ct || 'none'}`] }
      return { violations: this.check({ $ref: '#/components/schemas/Problem' }, parsed(), `${label} body`) }
    }
    const violations: string[] = []
    const response = op.op.responses?.[String(x.status)] ?? op.op.responses?.default
    if (!response) return { op, violations: [`${label}: status ${x.status} is not documented for ${op.id}`] }
    const def = this.resolve(response)
    const content = def.content as Json | undefined
    if (content) {
      const media = content[ct]
      if (!media) violations.push(`${label}: content-type ${ct || 'none'} not documented (expected ${Object.keys(content).join(', ')})`)
      else {
        const body = parsed()
        violations.push(...this.check(media.schema, body, `${label} body`))
        if (ct === 'application/problem+json' && (body as Json)?.status !== x.status) violations.push(`${label}: problem.status does not match the HTTP status`)
      }
    } else if (x.body.length > 0) {
      violations.push(`${label}: documented without a body but returned ${x.body.length} bytes`)
    }
    for (const [name, h] of Object.entries((def.headers ?? {}) as Json)) {
      const header = this.resolve(h)
      if (!header.required) continue
      const raw = x.headers[name.toLowerCase()]
      if (raw === undefined) {
        violations.push(`${label}: required header ${name} missing`)
        continue
      }
      const values = (Array.isArray(raw) ? raw : [raw]).map(String)
      const ok = values.some((val) => this.check(header.schema, header.schema?.type === 'integer' ? Number(val) : val, '').length === 0)
      if (!ok) violations.push(`${label}: header ${name} does not match its schema (${values.join(' | ')})`)
    }
    if (x.status >= 200 && x.status < 300 && op.op.requestBody) {
      const schema = this.resolve(op.op.requestBody).content?.['application/json']?.schema
      if (schema) violations.push(...this.check(schema, x.requestBody, `${label} request body`))
    }
    return { op, violations }
  }
}

let shared: Contract | undefined
export function contract(): Contract {
  shared ??= new Contract()
  return shared
}

/** Violations collected during the current test (drained by test/integration/contract-setup.ts). */
export const violations: string[] = []

/** Appends `<operationId> <status>` for the end-of-run coverage check (global teardown). */
export function recordCoverage(op: Operation, status: number): void {
  const file = process.env.CONTRACT_COVERAGE_FILE
  if (file) fs.appendFileSync(file, `${op.id} ${status}\n`)
}
