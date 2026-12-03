import type { PrismaService } from '../infra/prisma/prisma.service'

export const PUBLISHED_OUTBOX_RETENTION_DAYS = 7

/** Deletes idempotency records older than the TTL (DATABASE_DESIGN: idempotency_keys). */
export async function purgeIdempotencyKeys(prisma: PrismaService, ttlHours: number, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ttlHours * 3_600_000)
  const { count } = await prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: cutoff } } })
  return count
}

/** Deletes outbox rows published more than 7 days ago. Unpublished rows are never deleted. */
export async function purgePublishedOutbox(prisma: PrismaService, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - PUBLISHED_OUTBOX_RETENTION_DAYS * 86_400_000)
  const { count } = await prisma.outboxEvent.deleteMany({ where: { publishedAt: { lt: cutoff } } })
  return count
}
