import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { decodeCursor, toPage, type Page } from '../../common/pagination/cursor'
import { PrismaService } from '../../infra/prisma/prisma.service'
import type { AccessLogQuery } from './schemas'

export interface AccessLogItem {
  at: string
  actorName: string
  actorType: 'user' | 'provider' | 'system'
  action: string
  scope: string | null
  outcome: 'allowed' | 'denied'
}

interface Row {
  id: string
  occurred_at: Date
  sort_key: string
  actor_type: string
  actor_name: string | null
  action: string
  scope: string | null
  outcome: string
}

/**
 * "Who accessed MY data" (AUTHORIZATION_MATRIX §8). A deliberately narrow projection of audit_logs:
 *  - only rows whose subject is the caller, written by someone else (the caller's own actions and
 *    anonymous/security events — logins, failures, password changes — are not access to their data);
 *  - only actions in the `data.*` namespace (cross-user reads recorded by later phases);
 *  - only these output fields. IP hashes, request ids, client labels, resource ids and the free-form
 *    `details` JSON are never returned.
 */
@Injectable()
export class AccessLogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, q: AccessLogQuery): Promise<Page<AccessLogItem>> {
    const after = q.cursor ? decodeCursor(q.cursor) : null
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT a.id::text AS id, a.occurred_at,
             to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_key,
             a.actor_type, p.full_name AS actor_name, a.action, a.scope, a.outcome
      FROM audit_logs a
      LEFT JOIN user_profiles p ON p.user_id = a.actor_user_id
      WHERE a.subject_user_id = ${userId}::uuid
        AND a.actor_type IN ('user', 'provider', 'system', 'admin')
        AND a.actor_user_id IS DISTINCT FROM ${userId}::uuid
        AND a.action LIKE 'data.%'
        AND a.outcome IN ('allowed', 'denied')
        ${q.from ? Prisma.sql`AND a.occurred_at >= ${q.from}::timestamptz` : Prisma.empty}
        ${q.to ? Prisma.sql`AND a.occurred_at <= ${q.to}::timestamptz` : Prisma.empty}
        ${after ? Prisma.sql`AND (a.occurred_at, a.id) < (${after.sort}::timestamptz, ${after.id}::bigint)` : Prisma.empty}
      ORDER BY a.occurred_at DESC, a.id DESC
      LIMIT ${q.limit + 1}`
    const items = rows.map((r) => ({
      key: { sort: r.sort_key, id: r.id },
      item: {
        at: r.occurred_at.toISOString(),
        actorName: r.actor_type === 'user' ? (r.actor_name ?? 'Người dùng PUSO') : r.actor_type === 'provider' ? 'Cơ sở y tế' : 'PUSO',
        actorType: (r.actor_type === 'admin' ? 'system' : r.actor_type) as AccessLogItem['actorType'],
        action: r.action,
        scope: r.scope,
        outcome: r.outcome as AccessLogItem['outcome'],
      },
    }))
    const page = toPage(items, q.limit, (r) => r.key)
    return { items: page.items.map((r) => r.item), page: page.page }
  }
}
