import { Module, type OnModuleInit } from '@nestjs/common'
import { ConsentWithdrawalHooks } from '../../common/consent/withdrawal-hooks'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { EmergencyContactsService } from './contacts.service'
import { EmergencyController } from './emergency.controller'
import { EmergencyService } from './emergency.service'
import { MedicalCardService } from './medical-card.service'

@Module({
  imports: [AccessModule, ConsentModule],
  controllers: [EmergencyController],
  providers: [EmergencyService, EmergencyContactsService, MedicalCardService],
  exports: [EmergencyService],
})
export class EmergencyModule implements OnModuleInit {
  constructor(private readonly hooks: ConsentWithdrawalHooks) {}

  /**
   * Withdrawing `emergency_location` deletes the stored coordinates in the same transaction as the withdrawal. The read path also
   * checks consent, so a withdrawal is effective at once even before this runs; this makes it permanent as well.
   */
  onModuleInit(): void {
    this.hooks.register(async (tx, userId, purpose) => {
      if (purpose !== 'emergency_location') return
      await tx.$executeRaw`UPDATE emergency_events SET location_lat = NULL, location_lng = NULL, location_accuracy_m = NULL, location_captured_at = NULL
                           WHERE subject_user_id = ${userId}::uuid AND location_captured_at IS NOT NULL`
    })
  }
}
