import { PipeTransform } from '@nestjs/common'
import type { ZodType } from 'zod'
import { AppError } from '../errors/app-error'

/**
 * Validates and parses a request part with a zod schema.
 * DTO schemas should be `.strict()` so unknown fields (e.g. `role`, `subjectUserId`) are rejected (THREAT_MODEL T31).
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value)
    if (result.success) return result.data
    throw new AppError('VALIDATION_FAILED', undefined, {
      errors: result.error.issues.map((i) => ({ path: i.path.map(String).join('.') || '(root)', message: i.message })),
    })
  }
}
