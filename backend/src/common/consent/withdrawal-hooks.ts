import { Injectable } from '@nestjs/common'
import type { Tx } from '../../infra/prisma/prisma.service'

export type WithdrawalHandler = (tx: Tx, userId: string, purpose: string) => Promise<void>

/**
 * Lets the consent module tell other modules, inside the withdrawal's own transaction, that a
 * purpose was withdrawn — without importing them (consent must not depend on access control).
 * Handlers run in the same transaction as the ledger insert, so the withdrawal and its consequences
 * commit together or not at all.
 */
@Injectable()
export class ConsentWithdrawalHooks {
  private readonly handlers: WithdrawalHandler[] = []

  register(handler: WithdrawalHandler): void {
    this.handlers.push(handler)
  }

  async run(tx: Tx, userId: string, purpose: string): Promise<void> {
    for (const h of this.handlers) await h(tx, userId, purpose)
  }
}
