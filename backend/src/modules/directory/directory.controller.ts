import { Controller, Get, Param, Query } from '@nestjs/common'
import { ZodValidationPipe } from '../../common/validation/zod.pipe'
import { DirectoryService } from './directory.service'
import { AvailabilityQuerySchema, DoctorListQuerySchema, IdSchema, ProviderListQuerySchema, type AvailabilityQuery, type DoctorListQuery, type ProviderListQuery } from './schemas'

/** The directory holds no personal data: any signed-in user may read it (the global AuthGuard still applies). */
@Controller()
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @Get('providers') providers(@Query(new ZodValidationPipe(ProviderListQuerySchema)) q: ProviderListQuery) { return this.directory.providers(q) }
  @Get('providers/:providerId') provider(@Param('providerId', new ZodValidationPipe(IdSchema)) id: string) { return this.directory.provider1(id.toLowerCase()) }
  @Get('doctors') doctors(@Query(new ZodValidationPipe(DoctorListQuerySchema)) q: DoctorListQuery) { return this.directory.doctors(q) }
  @Get('doctors/:doctorId') doctor(@Param('doctorId', new ZodValidationPipe(IdSchema)) id: string) { return this.directory.doctor1(id.toLowerCase()) }
  @Get('doctors/:doctorId/availability')
  availability(@Param('doctorId', new ZodValidationPipe(IdSchema)) id: string, @Query(new ZodValidationPipe(AvailabilityQuerySchema)) q: AvailabilityQuery) { return this.directory.availability(id.toLowerCase(), q) }
}
