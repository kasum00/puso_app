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
/**
 * Pre-creates health_measurements partitions from 3 months back to 3 months ahead. Rows that already sit in the
 * default partition for a month are moved into the new partition (never lost). Returns how many were created.
 */
export async function ensureHealthPartitions(prisma: PrismaService): Promise<number> {
  const [r] = await prisma.$queryRaw<{ n: number }[]>`SELECT ensure_health_partitions((date_trunc('month', now()) - interval '3 months')::date, (date_trunc('month', now()) + interval '3 months')::date) AS n`
  return r?.n ?? 0
}

/** Rows in the default partition mean a month had no partition when data arrived: an operational signal, not an error. */
export async function healthDefaultPartitionRows(prisma: PrismaService): Promise<number> {
  const [r] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT health_default_partition_rows() AS n`
  return Number(r?.n ?? 0)
}

export async function ensureAuditPartitions(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`SELECT ensure_monthly_partitions('audit_logs'::regclass, 3)`
}

/** Provisional defaults (BD-57 #7): proposals, not approved retention rules. The worker runs these only when PURGE_*_ENABLED is on (default OFF). */
export const NOTIFICATION_RETENTION_DAYS = 180
export const EMERGENCY_LOCATION_RETENTION_DAYS = 30

/** Deletes notifications (and, by cascade, their delivery rows) older than 180 days, read or not. Returns how many. */
export async function purgeNotifications(prisma: PrismaService, now = new Date(), retentionDays = NOTIFICATION_RETENTION_DAYS): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000)
  const { count } = await prisma.notification.deleteMany({ where: { createdAt: { lt: cutoff } } })
  return count
}

/** Assistant conversations live 90 days (AI_INTEGRATION_ARCHITECTURE §5). Messages go with them (cascade). Returns how many conversations. */
export async function purgeExpiredAiConversations(prisma: PrismaService, now = new Date()): Promise<number> {
  return prisma.$executeRaw`DELETE FROM ai_conversations WHERE expires_at <= ${now}`
}

/**
 * An ended SOS keeps no coordinates beyond 30 days: the location columns are cleared, the event and its timeline stay.
 * (The trigger-free UPDATE is allowed: only location columns change.)
 */
export async function purgeEmergencyLocations(prisma: PrismaService, now = new Date(), retentionDays = EMERGENCY_LOCATION_RETENTION_DAYS): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000)
  return prisma.$executeRaw`
    UPDATE emergency_events SET location_lat = NULL, location_lng = NULL, location_accuracy_m = NULL, location_captured_at = NULL
    WHERE location_captured_at IS NOT NULL AND state IN ('cancelled', 'resolved') AND COALESCE(cancelled_at, resolved_at) < ${cutoff}`
}
