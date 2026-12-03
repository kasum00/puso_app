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

export const OTP_RETENTION_HOURS = 24
export const SESSION_RETENTION_DAYS = 90

/** Deletes OTP challenges older than 24 h (DATABASE_DESIGN: otp_challenges). */
export async function purgeOtpChallenges(prisma: PrismaService, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - OTP_RETENTION_HOURS * 3_600_000)
  const { count } = await prisma.otpChallenge.deleteMany({ where: { createdAt: { lt: cutoff } } })
  return count
}

/** Deletes sessions (and, by cascade, their refresh tokens) 90 days after they expired or were revoked. */
export async function purgeAuthSessions(prisma: PrismaService, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - SESSION_RETENTION_DAYS * 86_400_000)
  const { count } = await prisma.authSession.deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] } })
  return count
}

/** Pre-creates audit_logs partitions for the next 3 months (BD-22; function is SECURITY DEFINER). */
export async function ensureAuditPartitions(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`SELECT ensure_monthly_partitions('audit_logs'::regclass, 3)`
}
