import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { FilesService } from './files.service'
import { MemberRecordsController, RecordsController } from './records.controller'
import { RecordsService } from './records.service'

@Module({
  imports: [AccessModule],
  controllers: [MemberRecordsController, RecordsController],
  providers: [RecordsService, FilesService],
  exports: [RecordsService, FilesService],
})
export class RecordsModule {}
