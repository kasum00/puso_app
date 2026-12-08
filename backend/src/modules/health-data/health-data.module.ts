import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { ConsentModule } from '../consent'
import { IngestController, MeasurementsController, MemberHealthController } from './health-data.controller'
import { IngestService } from './ingest.service'
import { MeasurementsService, RollupWriter } from './measurements.service'
import { MetricCatalog } from './metrics'
import { ReadsService } from './reads.service'

@Module({
  imports: [AccessModule, ConsentModule],
  controllers: [MemberHealthController, MeasurementsController, IngestController],
  providers: [MetricCatalog, RollupWriter, MeasurementsService, IngestService, ReadsService],
  exports: [MetricCatalog, RollupWriter, ReadsService, MeasurementsService],
})
export class HealthDataModule {}
