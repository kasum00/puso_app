import { z } from 'zod'
import { isPrivateHost } from '../../config/env'

/**
 * The risk engine port (AI_INTEGRATION_ARCHITECTURE §3). Provider-independent: the service only knows this interface.
 * It receives STRUCTURED features only (daily means per metric) — never free text, never a name, phone or user id — and is only ever
 * asked about an APPROVED model version. A response is never trusted: it is validated against the contract and against the request.
 */
export const RISK_ENGINE = Symbol('RISK_ENGINE')

export interface RiskEngineRequest {
  model: { code: string; version: string }
  windowDays: number
  /** sha256 of (model, features): the engine's idempotency key; it identifies no person. */
  featureHash: string
  features: Record<string, { date: string; mean: number }[]>
}

/** The response contract (docs/backend/risk-engine.openapi.yaml `AssessResponse`). `category` is never a number: no probability exists. */
export const AssessResponseSchema = z.object({
  model: z.object({ code: z.string(), version: z.string(), validation_status: z.string() }).strict(),
  environment: z.enum(['development', 'staging', 'production']),
  status: z.enum(['computed', 'insufficient_data', 'withheld_low_confidence']),
  category: z.enum(['low', 'moderate', 'elevated']).nullable(),
  confidence: z.enum(['low', 'medium', 'high']).nullable(),
  factors: z.array(z.object({ code: z.string().min(1).max(64), label: z.string().min(1).max(160), kind: z.enum(['risk', 'protective', 'unknown']), evidenceRef: z.string().max(200).optional() }).strict()).max(20),
  missing: z.array(z.string().max(64)).max(20).default([]),
}).strict().superRefine((r, ctx) => {
  if (r.status === 'computed' && (r.category === null || r.confidence === null)) ctx.addIssue({ code: 'custom', message: 'a computed result needs category and confidence' })
  if (r.status !== 'computed' && r.category !== null) ctx.addIssue({ code: 'custom', path: ['category'], message: 'only a computed result carries a category' })
})
export type AssessResponse = z.infer<typeof AssessResponseSchema>

export type RiskEngineFailure = 'timeout' | 'unreachable' | 'bad_status' | 'invalid_response'
export class RiskEngineError extends Error {
  constructor(readonly reason: RiskEngineFailure) { super(`risk engine: ${reason}`); this.name = 'RiskEngineError' }
}

export interface RiskEngine {
  /** false ⇒ no engine at all (the default): every assessment is `not_available`. */
  readonly configured: boolean
  assess(req: RiskEngineRequest): Promise<AssessResponse>
}

export class NoRiskEngine implements RiskEngine {
  readonly configured = false
  assess(): Promise<AssessResponse> { return Promise.reject(new RiskEngineError('unreachable')) }
}

/** HTTP client of the private FastAPI service (POST /v1/assess, 5 s timeout, service token). */
export class FastApiRiskEngine implements RiskEngine {
  readonly configured = true
  constructor(private readonly baseUrl: string, private readonly token: string, private readonly timeoutMs: number, private readonly allowExternal: boolean) {
    if (!allowExternal && !isPrivateHost(new URL(baseUrl).hostname)) throw new Error('risk engine host is not on the private network')
  }

  async assess(req: RiskEngineRequest): Promise<AssessResponse> {
    let res: Response
    try {
      res = await fetch(new URL('/v1/assess', this.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}`, 'idempotency-key': req.featureHash },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error', // features never follow a redirect to another host
      })
    } catch (e) {
      const name = (e as { name?: string }).name
      throw new RiskEngineError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unreachable')
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw new RiskEngineError('bad_status') }
    let json: unknown
    try {
      const text = await res.text()
      if (text.length > 64 * 1024) throw new Error('too large')
      json = JSON.parse(text)
    } catch (e) {
      const name = (e as { name?: string }).name
      throw new RiskEngineError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'invalid_response')
    }
    const parsed = AssessResponseSchema.safeParse(json)
    if (!parsed.success) throw new RiskEngineError('invalid_response')
    return parsed.data
  }
}
