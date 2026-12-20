/** Phase 43: PUSO Brain — MRI não (FRONTEND_API_MAPPING Phase 43). Chỉ dữ liệu thật từ API; đầu ra AI chỉ có ở phía bác sĩ đọc. */
import type { Services } from '../interfaces'
import type { ImagingReaderStudyInfo, ImagingReviewInfo, ImagingStudyInfo, ImagingWorklistInfo } from '@/types/domain'
import { api } from './client'

const consentVersion = async (purpose: string) => (await api.get<{ items: { purpose: string; textVersion: string }[] }>('/me/consents')).items.find((c) => c.purpose === purpose)?.textVersion ?? '0'

export const imaging: Services['imaging'] = {
  async list() { return (await api.get<{ items: ImagingStudyInfo[] }>('/me/imaging-studies')).items },
  get: (id) => api.get<ImagingStudyInfo>(`/me/imaging-studies/${id}`),
  create: (recordId, studyDate) => api.postKeyed<ImagingStudyInfo>('/me/imaging-studies', { recordId, ...(studyDate ? { studyDate } : {}) }),
  share: (id, providerId) => api.put<ImagingStudyInfo>(`/me/imaging-studies/${id}/shares/${providerId}`, {}),
  async unshare(id, providerId) { await api.del(`/me/imaging-studies/${id}/shares/${providerId}`) },
  requestAnalysis: (id) => api.post<ImagingStudyInfo>(`/me/imaging-studies/${id}/analysis`, {}),
  async remove(id) { await api.del(`/me/imaging-studies/${id}`) },
  async consentGranted(purpose) { return (await api.get<{ items: { purpose: string; granted: boolean }[] }>('/me/consents')).items.some((c) => c.purpose === purpose && c.granted) },
  async grantConsent(purpose) { await api.put(`/me/consents/${purpose}`, { granted: true, textVersion: await consentVersion(purpose), source: 'settings' }) },
  worklist: () => api.get<ImagingWorklistInfo>('/imaging-review/worklist'),
  readerStudy: (id) => api.get<ImagingReaderStudyInfo>(`/imaging-review/studies/${id}`),
  sign: (id, input) => api.postKeyed<ImagingReviewInfo>(`/imaging-review/studies/${id}/reviews`, input),
  fhir: (reviewId) => api.get<Record<string, unknown>>(`/imaging-review/reviews/${reviewId}/fhir`),
}
