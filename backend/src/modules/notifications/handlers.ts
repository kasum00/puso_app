import type { Job } from 'bullmq'
import type { PrismaService } from '../../infra/prisma/prisma.service'
import type { DomainEventJob } from '../../infra/queue/queues'
import type { ChannelAdapter } from './channels'
import { createNotification } from './create'

/**
 * `security.session.reuse_detected` → one `security.refresh_reuse` notice to the account owner (M-4). The session id is the
 * source key: the same revocation can never notify twice. The notice holds no token, no session id and no device detail.
 */
export async function onSessionReuseDetected(deps: { prisma: PrismaService; adapters: readonly ChannelAdapter[]; now: () => Date }, job: Pick<Job<DomainEventJob>, 'data'>): Promise<void> {
  const { userId, sessionId } = job.data.payload as { userId: string; sessionId: string }
  await deps.prisma.$transaction(async (tx) => {
    await createNotification(tx, { recipientUserId: userId, templateCode: 'security.refresh_reuse', sourceKey: `sec:reuse:${sessionId}`, linkPath: '/settings/sessions' }, deps.adapters, deps.now())
  })
}
