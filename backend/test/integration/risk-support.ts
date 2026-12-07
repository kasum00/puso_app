import { randomUUID } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'

/** Registers a model version through the MIGRATOR role (the clinical process; the API role can only read the registry). Unique code per call: the test DB persists. */
export async function addModel(db: PrismaClient, over: { status?: string; source?: string; min?: number; spec?: unknown; code?: string } = {}): Promise<{ id: string; code: string; version: string }> {
  const code = over.code ?? `t${randomUUID().slice(0, 10)}`
  const status = over.status ?? 'approved'
  const approved = ['approved', 'suspended', 'retired'].includes(status)
  const [r] = await db.$queryRawUnsafe<{ id: string }[]>(
    `INSERT INTO risk_model_versions (code, version, kind, validation_status, clinical_owner, model_card_ref, min_data_completeness, input_spec, approved_at, source)
     VALUES ($1, '1', 'rules', $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING id::text`,
    code, status, approved ? 'test-owner' : null, approved ? 'test-card' : null, approved ? (over.min ?? 0.6) : null,
    approved ? JSON.stringify(over.spec ?? { windowDays: 3, features: ['heart_rate'] }) : null, approved ? new Date() : null, over.source ?? 'puso_entered')
  return { id: (r as { id: string }).id, code, version: '1' }
}

/** Retires every approved model so a test starts from "no approved model" (retirement is a legal transition). */
export const retireAll = (db: PrismaClient) => db.$executeRawUnsafe(`UPDATE risk_model_versions SET validation_status = 'retired' WHERE validation_status IN ('approved', 'suspended')`)
