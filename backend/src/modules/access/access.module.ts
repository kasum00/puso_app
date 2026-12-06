import { Module, OnModuleInit } from '@nestjs/common'
import { ConsentWithdrawalHooks } from '../../common/consent/withdrawal-hooks'
import { ConsentModule } from '../consent'
import { AccessController, FamilyController } from './access.controller'
import { AccessRequestsService } from './access-requests.service'
import { DataRequestsService } from './data-requests.service'
import { FamilyService } from './family.service'
import { GrantsService } from './grants.service'
import { AccessPolicy } from './policy'

@Module({
  imports: [ConsentModule],
  controllers: [FamilyController, AccessController],
  providers: [AccessPolicy, GrantsService, FamilyService, AccessRequestsService, DataRequestsService],
  exports: [AccessPolicy],
})
export class AccessModule implements OnModuleInit {
  constructor(private readonly hooks: ConsentWithdrawalHooks, private readonly grants: GrantsService) {}

  /**
   * Withdrawing `family_sharing` / `provider_sharing` revokes the matching grants in the same
   * transaction. The policy already refuses them while consent is withdrawn; revoking as well means
   * granting consent again later does NOT silently revive old shares (BD-40).
   */
  onModuleInit(): void {
    this.hooks.register(async (tx, userId, purpose) => {
      if (purpose === 'family_sharing') await this.grants.revokeAllForSubject(tx, userId, 'consent_withdrawn', 'user')
      if (purpose === 'provider_sharing') await this.grants.revokeAllForSubject(tx, userId, 'consent_withdrawn', 'provider')
    })
  }
}
