import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { AdherenceService } from './adherence.service'
import { DosesService } from './doses.service'
import { MedicationsController, MemberMedicationsController } from './medications.controller'
import { MedicationsService } from './medications.service'

@Module({
  imports: [AccessModule],
  controllers: [MemberMedicationsController, MedicationsController],
  providers: [MedicationsService, DosesService, AdherenceService],
  exports: [MedicationsService, DosesService, AdherenceService],
})
export class MedicationsModule {}
