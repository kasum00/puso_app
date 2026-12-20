/** Phase 39: hồ sơ nguy cơ dài hạn và đọc giấy tờ (FRONTEND_API_MAPPING Phase 39). Chỉ dữ liệu thật từ API. */
import type { Services } from '../interfaces'
import type { DocumentReadingInfo, RiskObservationInfo, RiskProfileInfo } from '@/types/domain'
import { api, memberIds } from './client'

const PURPOSE = 'document_reading'
const reading = (r: DocumentReadingInfo): DocumentReadingInfo => ({ id: r.id, recordId: r.recordId, status: r.status, model: r.model, proposals: r.proposals, droppedCount: r.droppedCount, failureReason: r.failureReason })
const profile = (p: RiskProfileInfo): RiskProfileInfo => ({ inputs: p.inputs, vars: p.vars.map((v) => ({ no: v.no, code: v.code, status: v.status, value: v.value, unit: v.unit, observedOn: v.observedOn, origin: v.origin, recordId: v.recordId })), disclaimer: p.disclaimer })

export const riskProfile: Services['riskProfile'] = {
  async get(m) { const me = m === 'self' || memberIds.toApi(m) === 'me'; return profile(await api.get<RiskProfileInfo>(me ? '/me/risk-profile' : `/members/${memberIds.toApi(m)}/risk-profile`)) },
  async answer(items) { return profile(await api.postKeyed<RiskProfileInfo>('/me/risk-profile/observations', { items })) },
  async history(varCode) { return (await api.get<{ items: RiskObservationInfo[] }>('/me/risk-profile/observations', { varCode })).items },
  async removeObservation(id) { await api.del(`/me/risk-profile/observations/${id}`) },
  async explain(varCode) { const r = await api.post<{ text: string; source: 'catalog' | 'local_model'; disclaimer: string }>('/me/risk-profile/explain', { varCode }); return { text: r.text, source: r.source, disclaimer: r.disclaimer } },
  async readingConsentGranted() { const r = await api.get<{ items: { purpose: string; granted: boolean }[] }>('/me/consents'); return r.items.some((c) => c.purpose === PURPOSE && c.granted) },
  async grantReadingConsent() { const r = await api.get<{ items: { purpose: string; textVersion: string }[] }>('/me/consents'); await api.put(`/me/consents/${PURPOSE}`, { granted: true, textVersion: r.items.find((c) => c.purpose === PURPOSE)?.textVersion ?? '0', source: 'settings' }) },
  async startReading(recordId) { return reading(await api.post<DocumentReadingInfo>('/me/document-extractions', { recordId })) },
  async reading(id) { return reading(await api.get<DocumentReadingInfo>(`/me/document-extractions/${id}`)) },
  async confirmReading(id, items) { const r = await api.post<{ added: number }>(`/me/document-extractions/${id}/confirm`, { items }); return { added: r.added } },
  async discardReading(id) { await api.del(`/me/document-extractions/${id}`) },
}
