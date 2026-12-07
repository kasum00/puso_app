import { z } from 'zod'

const instant = z.string().datetime({ offset: true })
export const RECORD_TYPES = ['lab', 'prescription', 'imaging', 'visit', 'upload', 'other'] as const

/**
 * `mime` and `size` are deliberately NOT narrowed to the allowlist/limit here: an unsupported type must answer 415 and an oversized
 * file 413 (the documented statuses), not a generic 422. The allowlist (PDF, JPEG, PNG) and the 15 MiB limit are enforced in the
 * service and documented on the OpenAPI schema.
 */
export const UploadRequestSchema = z.object({
  fileName: z.string().min(1).max(200),
  mime: z.string().min(1).max(100).describe('One of application/pdf, image/jpeg, image/png (otherwise 415).'),
  size: z.number().int().min(1).describe('Bytes, at most 15728640 (otherwise 413).'),
}).strict()
export type UploadRequestBody = z.infer<typeof UploadRequestSchema>

export const RecordCreateSchema = z.object({
  fileId: z.string().uuid(),
  type: z.enum(RECORD_TYPES),
  title: z.string().trim().min(1).max(120),
  recordedAt: instant.optional(),
  providerName: z.string().trim().min(1).max(120).optional(),
}).strict()
export type RecordCreateBody = z.infer<typeof RecordCreateSchema>

export const RecordListQuerySchema = z.object({
  type: z.enum(RECORD_TYPES).optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()
export type RecordListQuery = z.infer<typeof RecordListQuerySchema>

export const RecordIdSchema = z.string().uuid()

export const RECORD_REQUEST_BODIES = { UploadRequest: UploadRequestSchema, RecordCreate: RecordCreateSchema }
