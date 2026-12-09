/**
 * Queue names. Events from the outbox are routed to a queue by the module prefix of their
 * type (`<module>.<entity>.<verb>`). Modules add their consumers in later phases.
 */
export const QUEUE_DOMAIN_EVENTS = 'domain-events'
export const QUEUE_MAINTENANCE = 'maintenance'
/**
 * Emergency (SOS) events have their OWN queue and worker (Phase 24): ordinary traffic on `domain-events` can never sit in
 * front of them, however long its backlog. Routing is by event type prefix, see `queueForEvent`.
 */
export const QUEUE_EMERGENCY = 'emergency-events'
export const queueForEvent = (type: string): typeof QUEUE_EMERGENCY | typeof QUEUE_DOMAIN_EVENTS => (type.startsWith('emergency.') ? QUEUE_EMERGENCY : QUEUE_DOMAIN_EVENTS)
/** SMS delivery (Phase 19.1). Jobs are short-lived and removed when finished; OTP codes inside are sealed. */
export const QUEUE_SMS = 'sms-delivery'

export const JOB_PURGE_IDEMPOTENCY = 'purge-idempotency-keys'
export const JOB_PURGE_OUTBOX = 'purge-published-outbox'
export const JOB_PURGE_OTP = 'purge-otp-challenges'
export const JOB_PURGE_SESSIONS = 'purge-auth-sessions'
export const JOB_AUDIT_PARTITIONS = 'ensure-audit-partitions'
export const JOB_HEALTH_PARTITIONS = 'ensure-health-partitions'
export const JOB_NOTIFICATION_RETRY = 'retry-failed-notification-deliveries'
export const JOB_PURGE_NOTIFICATIONS = 'purge-notifications'
export const JOB_PURGE_AI_CONVERSATIONS = 'purge-ai-conversations'
export const JOB_PURGE_EMERGENCY_LOCATIONS = 'purge-emergency-locations'
export const JOB_QUEUE_STATS = 'log-queue-stats'
export const JOB_MEDICATION_GENERATE = 'generate-dose-events'
export const JOB_MEDICATION_MISSED = 'mark-missed-doses'
export const JOB_MEDICATION_REMINDERS = 'send-dose-reminders'
export const JOB_LIFESTYLE_REMINDERS = 'send-lifestyle-reminders'
export const JOB_FILE_RECOVER = 'recover-stuck-file-scans'
export const JOB_FILE_ABANDONED = 'purge-abandoned-uploads'

export interface DomainEventJob {
  outboxId: string
  type: string
  payload: Record<string, unknown>
  createdAt: string
}
