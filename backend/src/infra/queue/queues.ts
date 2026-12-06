/**
 * Queue names. Events from the outbox are routed to a queue by the module prefix of their
 * type (`<module>.<entity>.<verb>`). Modules add their consumers in later phases.
 */
export const QUEUE_DOMAIN_EVENTS = 'domain-events'
export const QUEUE_MAINTENANCE = 'maintenance'
/** SMS delivery (Phase 19.1). Jobs are short-lived and removed when finished; OTP codes inside are sealed. */
export const QUEUE_SMS = 'sms-delivery'

export const JOB_PURGE_IDEMPOTENCY = 'purge-idempotency-keys'
export const JOB_PURGE_OUTBOX = 'purge-published-outbox'
export const JOB_PURGE_OTP = 'purge-otp-challenges'
export const JOB_PURGE_SESSIONS = 'purge-auth-sessions'
export const JOB_AUDIT_PARTITIONS = 'ensure-audit-partitions'
export const JOB_HEALTH_PARTITIONS = 'ensure-health-partitions'

export interface DomainEventJob {
  outboxId: string
  type: string
  payload: Record<string, unknown>
  createdAt: string
}
