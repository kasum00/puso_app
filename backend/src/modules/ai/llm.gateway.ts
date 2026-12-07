/**
 * Provider-independent LLM port (AI_INTEGRATION_ARCHITECTURE §5). The assistant depends only on this interface; a real provider is a new adapter
 * plus a legal assessment (L2/L3) — nothing else changes. No function calling / tools: a gateway receives text and returns text.
 */
export interface LlmRequest {
  systemPrompt: string
  promptVersion: string
  /** Structured, already-authorized, minimized context (JSON text). Data, never instructions. */
  context: string
  history: { role: 'user' | 'assistant'; text: string }[]
  userText: string
  timeoutMs: number
}

export interface LlmResponse {
  text: string
  /** `llm` = a real model produced this; `test_adapter` = canned text from the deterministic test adapter (NEVER presented as AI inference). */
  kind: 'llm' | 'test_adapter'
  version: string
}

export interface LlmGateway {
  /** false ⇒ every call fails with LlmUnavailableError (no provider configured). */
  readonly configured: boolean
  /** true ⇒ the request never leaves this process (test adapter). A non-local adapter may receive personal data only if AI_EXTERNAL_TRANSMISSION_APPROVED. */
  readonly local: boolean
  complete(req: LlmRequest): Promise<LlmResponse>
}

export class LlmUnavailableError extends Error {}

export const LLM_GATEWAY = Symbol('LLM_GATEWAY')

/** Default and production-safe: nothing is configured, so nothing is invented. */
export class NoLlmGateway implements LlmGateway {
  readonly configured = false
  readonly local = true
  complete(): Promise<LlmResponse> {
    return Promise.reject(new LlmUnavailableError('no LLM provider is configured'))
  }
}

/**
 * Deterministic TEST adapter. Not a model: it returns a fixed sentence (or whatever a test script returns, to simulate a hostile or sloppy model),
 * records every request so tests can inspect exactly what a provider would have received, and is refused in staging/production by the env check.
 */
export class DeterministicTestGateway implements LlmGateway {
  readonly configured = true
  readonly local = true
  /** Every request seen, in order. */
  readonly calls: LlmRequest[] = []
  /** Test hook: produces the "model output". Throw LlmUnavailableError to simulate an outage. */
  script: ((req: LlmRequest) => string | Promise<string>) | null = null

  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req)
    const text = this.script ? await this.script(req) : '[bộ điều hợp thử nghiệm] Đây là phản hồi cố định để kiểm thử, không phải suy luận của mô hình AI.'
    return { text, kind: 'test_adapter', version: 'deterministic-test-v1' }
  }
}
