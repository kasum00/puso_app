import type { Job } from 'bullmq'
import { AuditService } from '../../common/audit/audit.service'
import type { DomainEventJob } from '../../infra/queue/queues'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import type { AccessPolicy } from '../access'
import { createNotification, type ChannelAdapter } from '../notifications'
import { evaluateAlerts } from './engine'
import type { RuleEvaluator } from './evaluators'

export interface AlertWorkerDeps { prisma: PrismaService; policy: AccessPolicy; audit: AuditService; evaluators: readonly RuleEvaluator[]; adapters: readonly ChannelAdapter[]; now: () => Date }

/** A measurement change may satisfy an approved rule. With no approved rule (today) this is one cheap read and nothing else. */
export async function onMeasurementsChanged(deps: AlertWorkerDeps, job: Pick<Job<DomainEventJob>, 'data'>): Promise<void> {
  const { subjectId } = job.data.payload as { subjectId: string }
  await evaluateAlerts(deps.prisma, deps.policy, deps.audit, deps.evaluators, subjectId, deps.now())
}

/**
 * `alert.alert.created` → one in-app notification per recipient. Idempotent: the source key makes a redelivered event, a retry
 * after a crash, or a second worker produce exactly the same inbox. The notification carries no alert content (rendered at read time).
 */
export async function onAlertCreated(deps: AlertWorkerDeps, job: Pick<Job<DomainEventJob>, 'data'>): Promise<void> {
  const { alertId, subjectId } = job.data.payload as { alertId: string; subjectId: string }
  await deps.prisma.$transaction(async (tx) => {
    const recipients = await tx.alertRecipient.findMany({ where: { alertId }, select: { userId: true } })
    for (const r of recipients) {
      await createNotification(tx, {
        recipientUserId: r.userId, templateCode: 'alert.new', params: { alertId }, aboutSubjectId: subjectId, aboutScope: r.userId === subjectId ? undefined : 'alerts',
        linkPath: `/alerts/${alertId}`, sourceKey: `alert:${alertId}`,
      }, deps.adapters, deps.now())
    }
    await tx.alertRecipient.updateMany({ where: { alertId, notifiedAt: null }, data: { notifiedAt: deps.now() } })
  })
}
