import { z } from 'zod'
import { MemberParamSchema } from '../access'

export const ConversationCreateSchema = z.object({ memberId: MemberParamSchema.optional() }).strict()
export type ConversationCreateBody = z.infer<typeof ConversationCreateSchema>

export const MessageCreateSchema = z.object({ text: z.string().min(1).max(2000) }).strict()
export type MessageCreateBody = z.infer<typeof MessageCreateSchema>

export const MessageListQuerySchema = z.object({ cursor: z.string().min(1).max(512).optional(), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict()
export type MessageListQuery = z.infer<typeof MessageListQuerySchema>

export const IdSchema = z.string().uuid()
export const AI_REQUEST_BODIES = { ConversationCreate: ConversationCreateSchema, MessageCreate: MessageCreateSchema }
