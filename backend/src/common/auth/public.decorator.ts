import { SetMetadata } from '@nestjs/common'

export const IS_PUBLIC = 'puso:isPublic'
/** Opts a route out of the global AuthGuard. Every use must be justified by API_DESIGN ("public"). */
export const Public = () => SetMetadata(IS_PUBLIC, true)
