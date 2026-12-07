import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { AuditService } from '../../common/audit/audit.service'
import { AppError, notFound } from '../../common/errors/app-error'
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor'
import { RATE_LIMITS, RateLimiter } from '../../common/rate-limit/rate-limiter'
import { Clock } from '../../common/time/clock'
import { ENV, type Env } from '../../config/env'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'
import { AccessPolicy } from '../access'
import type { RequestContext } from '../auth'
import { ConsentService } from '../consent'
import { ContextBuilder } from './context.builder'
import { EMERGENCY_TEXT, SYSTEM_PROMPT, SYSTEM_PROMPT_VERSION, cleanInput, detectEmergency, filterOutput } from './guardrails'
import { LLM_GATEWAY, LlmUnavailableError, type LlmGateway } from './llm.gateway'
import type { ConversationCreateBody, MessageCreateBody, MessageListQuery } from './schemas'

const RETENTION_DAYS = 90
const MAX_MESSAGES_PER_CONVERSATION = 200
const HISTORY_TURNS = 6

export interface ConversationView { id: string; memberId: string; createdAt: string; expiresAt: string }
export interface AiMessageView {
  id: string; role: 'user' | 'assistant'; text: string; createdAt: string
  safety: { flag: 'none' | 'refused' | 'emergency_redirect' | 'redacted' } | null
  sources: string[]
  generator: { kind: 'static_safety' | 'llm' | 'test_adapter'; version: string } | null
}
interface MRow { id: string; role: 'user' | 'assistant'; body: string; safety_flag: 'none' | 'refused' | 'emergency_redirect' | 'redacted' | null; sources: string[]; generator_kind: 'static_safety' | 'llm' | 'test_adapter' | null; generator_version: string | null; created_at: Date }
interface CRow { id: string; owner: string; subject: string; created_at: Date; expires_at: Date }

const mview = (r: MRow): AiMessageView => ({
  id: r.id, role: r.role, text: r.body, createdAt: r.created_at.toISOString(), safety: r.safety_flag ? { flag: r.safety_flag } : null, sources: r.sources,
  generator: r.generator_kind ? { kind: r.generator_kind, version: r.generator_version ?? '' } : null,
})
const cview = (r: CRow): ConversationView => ({ id: r.id, memberId: r.subject, createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString() })

/**
 * The assistant (BD-70). Order of every message, and why:
 *  1. the conversation must be the caller's and unexpired (404 otherwise: nobody else's conversation exists);
 *  2. an emergency phrase is answered by a FIXED text — no model, no personal data, works even with no provider (and is labelled `static_safety`);
 *  3. the provider must exist (else 503 AI_UNAVAILABLE, nothing stored, nothing invented);
 *  4. permissions (insights + vitals) AND the subject's `ai_analysis` consent are re-checked NOW — never trusted from conversation creation;
 *  5. context is rebuilt for this message only; nothing leaves the process unless the adapter is local or external transmission is approved;
 *  6. the model's text passes the output filter; unsafe ⇒ fixed refusal (the original is dropped);
 *  7. consent/permission are checked AGAIN after the model returns, before anything is stored or shown (withdrawal during the call wins).
 */
@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService, private readonly policy: AccessPolicy, private readonly consent: ConsentService, private readonly contexts: ContextBuilder,
    private readonly audit: AuditService, private readonly clock: Clock, private readonly limiter: RateLimiter, @Inject(ENV) private readonly env: Env, @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
  ) {}

  /** AccessPolicy (insights, and vitals for the data itself) + the SUBJECT's ai_analysis consent. Throws 404/403/CONSENT_REQUIRED. */
  private async authorizeUse(tx: Tx, actorId: string, subjectId: string, ctx: RequestContext): Promise<void> {
    await this.policy.authorize({ actorId, subjectId, action: 'read', resourceType: 'ai_assistant' }, ctx, tx)
    await this.policy.authorize({ actorId, subjectId, action: 'read', resourceType: 'vitals_latest' }, ctx, tx)
    if (!(await this.consent.hasCurrent(subjectId, 'ai_analysis', tx))) throw new AppError('CONSENT_REQUIRED', undefined, { purpose: 'ai_analysis' })
  }

  async create(actorId: string, body: ConversationCreateBody, ctx: RequestContext): Promise<ConversationView> {
    const subjectId = !body.memberId || body.memberId === 'me' ? actorId : body.memberId.toLowerCase()
    const row = await this.prisma.$transaction(async (tx) => {
      await this.authorizeUse(tx, actorId, subjectId, ctx) // 404/403/consent first: availability is not a way to probe who exists
      if (!this.llm.configured) throw new AppError('AI_UNAVAILABLE', 'No AI provider is configured.')
      const now = this.clock.now()
      const [c] = await tx.$queryRaw<CRow[]>`
        INSERT INTO ai_conversations (owner_user_id, subject_user_id, created_at, expires_at)
        VALUES (${actorId}::uuid, ${subjectId}::uuid, ${now}, ${new Date(now.getTime() + RETENTION_DAYS * 86_400_000)})
        RETURNING id::text, owner_user_id::text AS owner, subject_user_id::text AS subject, created_at, expires_at`
      const created = c as CRow
      await this.audit.record({ action: 'ai.conversation.created', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: subjectId, resourceType: 'ai_conversation', resourceId: created.id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
      return created
    })
    return cview(row)
  }

  private async load(tx: Tx, actorId: string, id: string): Promise<CRow> {
    const [c] = await tx.$queryRaw<CRow[]>`SELECT id::text, owner_user_id::text AS owner, subject_user_id::text AS subject, created_at, expires_at FROM ai_conversations WHERE id = ${id}::uuid`
    if (!c || c.owner !== actorId || c.expires_at.getTime() <= this.clock.now().getTime()) throw notFound() // someone else's, expired and missing look the same
    return c
  }

  async messages(actorId: string, id: string, q: MessageListQuery): Promise<{ items: AiMessageView[]; page: { nextCursor: string | null } }> {
    return this.prisma.$transaction(async (tx) => {
      await this.load(tx, actorId, id)
      const cur = q.cursor ? decodeCursor(q.cursor) : null
      const curAt = cur ? new Date(cur.sort) : null
      if (cur && (Number.isNaN((curAt as Date).getTime()) || !/^[0-9a-f-]{36}$/.test(cur.id))) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'cursor', message: 'Invalid cursor' }] })
      const rows = await tx.$queryRaw<MRow[]>`
        SELECT id::text, role, body, safety_flag, sources, generator_kind, generator_version, created_at FROM ai_messages
        WHERE conversation_id = ${id}::uuid ${cur && curAt ? Prisma.sql`AND (created_at, id) < (${curAt}, ${cur.id}::uuid)` : Prisma.empty}
        ORDER BY created_at DESC, id DESC LIMIT ${q.limit + 1}`
      const more = rows.length > q.limit
      const page = more ? rows.slice(0, q.limit) : rows
      const last = page[page.length - 1]
      return { items: page.map(mview), page: { nextCursor: more && last ? encodeCursor({ sort: last.created_at.toISOString(), id: last.id }) : null } }
    })
  }

  async remove(actorId: string, id: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const c = await this.load(tx, actorId, id)
      await tx.$executeRaw`DELETE FROM ai_conversations WHERE id = ${id}::uuid` // messages cascade: deleted for real
      await this.audit.record({ action: 'ai.conversation.deleted', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: c.subject, resourceType: 'ai_conversation', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
    })
  }

  private async store(tx: Tx, conversationId: string, user: string, a: { text: string; flag: 'none' | 'refused' | 'emergency_redirect' | 'redacted'; sources: string[]; kind: 'static_safety' | 'llm' | 'test_adapter'; version: string }, now: Date): Promise<AiMessageView> {
    await tx.$executeRaw`INSERT INTO ai_messages (conversation_id, role, body, created_at) VALUES (${conversationId}::uuid, 'user', ${user}, ${new Date(now.getTime() - 1)})`
    const [r] = await tx.$queryRaw<MRow[]>`
      INSERT INTO ai_messages (conversation_id, role, body, safety_flag, sources, generator_kind, generator_version, created_at)
      VALUES (${conversationId}::uuid, 'assistant', ${a.text}, ${a.flag}, ${a.sources}::text[], ${a.kind}, ${a.version}, ${now})
      RETURNING id::text, role, body, safety_flag, sources, generator_kind, generator_version, created_at`
    return mview(r as MRow)
  }

  async send(actorId: string, id: string, body: MessageCreateBody, ctx: RequestContext): Promise<AiMessageView> {
    const text = cleanInput(body.text)
    if (!text) throw new AppError('VALIDATION_FAILED', undefined, { errors: [{ path: 'text', message: 'Empty' }] })
    await this.limiter.consume(RATE_LIMITS.aiMessagesPerUser, actorId)

    // 1–2. ownership, size cap, emergency shortcut (no model, no data)
    const head = await this.prisma.$transaction(async (tx) => {
      const c = await this.load(tx, actorId, id)
      const [n] = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM ai_messages WHERE conversation_id = ${id}::uuid`
      if (Number(n?.n ?? 0) >= MAX_MESSAGES_PER_CONVERSATION) throw new AppError('LIMIT_REACHED', 'This conversation is full; start a new one.')
      if (detectEmergency(text)) {
        const m = await this.store(tx, id, text, { text: EMERGENCY_TEXT, flag: 'emergency_redirect', sources: [], kind: 'static_safety', version: 'emergency-v1' }, this.clock.now())
        await this.audit.record({ action: 'ai.message.emergency_redirect', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: c.subject, resourceType: 'ai_conversation', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel }, tx)
        return { conv: c, emergency: m }
      }
      return { conv: c, emergency: null }
    })
    if (head.emergency) return head.emergency
    const conv = head.conv

    // 3. a provider must exist
    if (!this.llm.configured) throw new AppError('AI_UNAVAILABLE', 'No AI provider is configured.')
    // 4–5. permissions + consent NOW, then context for this message only
    const prepared = await this.prisma.$transaction(async (tx) => {
      await this.authorizeUse(tx, actorId, conv.subject, ctx)
      const history = await tx.$queryRaw<{ role: 'user' | 'assistant'; body: string }[]>`
        SELECT role, body FROM (SELECT role, body, created_at, id FROM ai_messages WHERE conversation_id = ${id}::uuid ORDER BY created_at DESC, id DESC LIMIT ${HISTORY_TURNS}) h ORDER BY created_at, id`
      return history
    })
    const context = await this.contexts.build(actorId, conv.subject, ctx)
    if (!this.llm.local && !this.env.AI_EXTERNAL_TRANSMISSION_APPROVED) throw new AppError('AI_UNAVAILABLE', 'External transmission of personal data is not approved.')

    let raw: string
    let kind: 'llm' | 'test_adapter'
    let version: string
    try {
      const out = await Promise.race([
        this.llm.complete({ systemPrompt: SYSTEM_PROMPT, promptVersion: SYSTEM_PROMPT_VERSION, context: context.text, history: prepared.map((h) => ({ role: h.role, text: h.body })), userText: text, timeoutMs: this.env.LLM_TIMEOUT_MS }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new LlmUnavailableError('timeout')), this.env.LLM_TIMEOUT_MS).unref()),
      ])
      raw = out.text; kind = out.kind; version = out.version
    } catch (e) {
      if (e instanceof LlmUnavailableError) throw new AppError('AI_UNAVAILABLE')
      throw new AppError('AI_UNAVAILABLE') // any provider failure is "unavailable", never a stack trace or a half answer
    }

    // 6. output filter
    const verdict = filterOutput(raw)
    // 7. withdrawal/revocation during the call wins; only then store and show
    return this.prisma.$transaction(async (tx) => {
      await this.authorizeUse(tx, actorId, conv.subject, ctx)
      const m = await this.store(tx, id, text, { text: verdict.text, flag: verdict.flag, sources: verdict.flag === 'refused' ? [] : context.sources, kind, version: `${version}/${SYSTEM_PROMPT_VERSION}` }, this.clock.now())
      // Never the text of either side: only that an answer happened, from what, and what the filter did.
      await this.audit.record({ action: 'ai.message.answered', outcome: 'allowed', actorType: 'user', actorUserId: actorId, subjectUserId: conv.subject, resourceType: 'ai_conversation', resourceId: id, requestId: ctx.requestId, ipHash: ctx.ipHash, clientLabel: ctx.clientLabel, details: { generator: kind, safety: verdict.flag, reasons: verdict.reasons.join(','), contextItems: context.items } }, tx)
      return m
    })
  }
}
