import { Module } from '@nestjs/common'
import { AccessModule } from '../access'
import { GoalsService } from './goals.service'
import { GoalsController, ProgramsController } from './programs.controller'
import { ProgramsService } from './programs.service'

@Module({ imports: [AccessModule], controllers: [ProgramsController, GoalsController], providers: [ProgramsService, GoalsService], exports: [ProgramsService, GoalsService] })
export class ProgramsModule {}
