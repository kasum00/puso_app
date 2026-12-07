import { z } from 'zod'

export const PROVIDER_TYPES = ['hospital', 'clinic', 'pharmacy', 'other'] as const

export const ProviderListQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  type: z.enum(PROVIDER_TYPES).optional(),
  department: z.string().trim().min(1).max(100).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict().refine((q) => (q.lat === undefined) === (q.lng === undefined), { message: 'lat and lng go together', path: ['lat'] })
export type ProviderListQuery = z.infer<typeof ProviderListQuerySchema>

export const DoctorListQuerySchema = z.object({
  providerId: z.string().uuid().optional(),
  specialty: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()
export type DoctorListQuery = z.infer<typeof DoctorListQuerySchema>

export const AvailabilityQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
}).strict()
export type AvailabilityQuery = z.infer<typeof AvailabilityQuerySchema>

export const IdSchema = z.string().uuid()
