import { z } from 'zod'
import { PageQuerySchema } from '../../common/pagination/cursor'

const instant = z.string().datetime({ offset: true })
export const AccessLogQuerySchema = PageQuerySchema.extend({ from: instant.optional(), to: instant.optional() })
  .strict()
  .refine((q) => !q.from || !q.to || new Date(q.from).getTime() <= new Date(q.to).getTime(), { message: '`from` phải trước `to`', path: ['from'] })
export type AccessLogQuery = z.infer<typeof AccessLogQuerySchema>
