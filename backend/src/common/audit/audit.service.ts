import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service'

export interface AuditEntry {
  /** `<module>.<entity>.<verb>` e.g. `auth.login.failed`. */
  action: string
  outcome: 'allowed' | 'denied' | 'error'
  actorType: 'user' | 'provider' | 'system' | 'admin' | 'anonymous'
  actorUserId?: string | null
  subjectUserId?: string | null
  resourceType?: string
  resourceId?: string
  /** Data scope (`vitals`, `records`, ...) for access events; shown to the subject in /me/access-log. */
  scope?: string
  requestId?: string
  ipHash?: string | null
  clientLabel?: string | null
  /** Ids, codes and reasons only. Never passwords, OTP codes, tokens, phone numbers or health values. */
  details?: Record<string, string | number | boolean | null>
}

const FORBIDDEN_DETAIL_KEYS = /pass|otp|code|token|secret|phone|value|cookie/i

/**
 * Append-only security/audit trail (AUTHORIZATION_MATRIX §8). Written synchronously so a
 * security event is never lost to a queue; pass `tx` to commit it with the change it describes.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Tx): Promise<void> {
    const details = entry.details ?? {}
    for (const k of Object.keys(details)) {
      if (FORBIDDEN_DETAIL_KEYS.test(k)) throw new Error(`audit details may not contain "${k}"`)
    }
    const data: Prisma.AuditLogUncheckedCreateInput = {
      action: entry.action,
      outcome: entry.outcome,
      actorType: entry.actorType,
      actorUserId: entry.actorUserId ?? null,
      subjectUserId: entry.subjectUserId ?? null,
      resourceType: entry.resourceType ?? null,
      resourceId: entry.resourceId ?? null,
      scope: entry.scope ?? null,
      requestId: entry.requestId ?? null,
      ipHash: entry.ipHash ?? null,
      clientLabel: entry.clientLabel ?? null,
      details,
    }
    await (tx ?? this.prisma).auditLog.create({ data })
  }
}
