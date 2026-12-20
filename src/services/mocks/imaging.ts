/**
 * Chế độ mock (Phase 43): ca MRI chỉ trong bộ nhớ của tab. Không có mô hình nào chạy: "gợi ý AI" ở mock là dữ liệu MÔ PHỎNG, ghi rõ như vậy,
 * và chỉ hiện ở màn hình bác sĩ đọc. Người dùng mock cũng là "bác sĩ đọc" của một cơ sở giả để xem được cả hai phía.
 */
import type { ImagingService } from '../interfaces'
import type { ImagingReaderStudyInfo, ImagingReviewInfo, ImagingStudyInfo } from '@/types/domain'

const PROVIDER = { id: 'prov-mock-1', name: 'Bệnh viện mô phỏng (dữ liệu giả)' }
const DISCLAIMER = 'Gợi ý từ mô hình nghiên cứu, chưa được cấp phép là thiết bị y tế; không phải chẩn đoán. Điểm số là đầu ra của mô hình, không phải xác suất bệnh của người này. Người đọc chịu trách nhiệm kết luận.'
let studies: ImagingStudyInfo[] = []
let reviews: (ImagingReviewInfo & { studyId: string; aiRunId?: string })[] = []
let consents = new Set<string>()
const later = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), import.meta.env?.MODE === 'test' ? 0 : 150))
const now = () => new Date().toISOString()
/** Chỉ dùng trong kiểm thử. */
export function resetImagingMock() { studies = []; reviews = []; consents = new Set() }
const find = (id: string) => { const s = studies.find((x) => x.id === id); if (!s) throw new Error('Không tìm thấy ca chụp.'); return s }
type Stored = ImagingReviewInfo & { studyId: string; aiRunId?: string }
const forReader = (r: Stored): ImagingReviewInfo => ({ id: r.id, providerName: r.providerName, reviewerName: r.reviewerName, finding: r.finding, aiAgreement: r.aiAgreement, reportText: r.reportText, recommendation: r.recommendation, signedAt: r.signedAt, supersedesId: r.supersedesId })
/** Người dùng không thấy mức đồng ý với AI (BD-111). */
const forUser = (r: Stored): ImagingStudyInfo['reviews'][number] => ({ id: r.id, providerName: r.providerName, reviewerName: r.reviewerName, finding: r.finding, reportText: r.reportText, recommendation: r.recommendation, signedAt: r.signedAt, supersedesId: r.supersedesId })
const withReviews = (s: ImagingStudyInfo): ImagingStudyInfo => ({ ...s, reviews: reviews.filter((r) => r.studyId === s.id).map(forUser).reverse() })

export const mockImaging: ImagingService = {
  list: () => later(studies.map(withReviews)),
  get: async (id) => later(withReviews(find(id))),
  async create(recordId, studyDate) {
    const ex = studies.find((s) => s.recordId === recordId)
    if (ex) return later(withReviews(ex))
    const s: ImagingStudyInfo = { id: `img-${studies.length + 1}`, recordId, title: 'MRI não (mô phỏng)', studyDate: studyDate ?? null, file: { scanStatus: 'clean' }, series: [], analysis: null, shares: [], reviews: [], createdAt: now() }
    studies.push(s); return later(s)
  },
  async share(id, providerId) {
    if (!consents.has('provider_sharing')) throw new Error('Cần đồng ý chia sẻ dữ liệu với cơ sở y tế.')
    const s = find(id)
    if (!s.shares.some((x) => x.providerId === providerId)) s.shares.push({ providerId, providerName: PROVIDER.name, sharedAt: now() })
    return later(withReviews(s))
  },
  async unshare(id, providerId) { const s = find(id); s.shares = s.shares.filter((x) => x.providerId !== providerId); return later(undefined) },
  async requestAnalysis(id) {
    if (!consents.has('imaging_ai')) throw new Error('Cần đồng ý cho AI phân tích ảnh MRI.')
    const s = find(id)
    if (!s.shares.length) throw new Error('Hãy chia sẻ ca chụp với một cơ sở có bác sĩ đọc trước: gợi ý AI chỉ dành cho bác sĩ.')
    s.analysis = { id: `run-${id}`, status: 'completed', requestedAt: now(), completedAt: now() }
    s.series = [{ sequence: 'FLAIR', slices: 155 }, { sequence: 'T1C', slices: 155 }, { sequence: 'T2', slices: 155 }]
    return later(withReviews(s))
  },
  async remove(id) { studies = studies.filter((s) => s.id !== id); return later(undefined) },
  consentGranted: async (p) => later(consents.has(p)),
  async grantConsent(p) { consents.add(p); return later(undefined) },
  worklist: async () => later({ provider: PROVIDER, items: studies.filter((s) => s.shares.length).map((s) => ({ studyId: s.id, patientName: 'Người dùng mô phỏng', studyDate: s.studyDate, sharedAt: s.shares[0]?.sharedAt ?? now(), analysis: s.analysis ? { id: s.analysis.id, status: s.analysis.status } : null, reviewed: reviews.some((r) => r.studyId === s.id) })) }),
  async readerStudy(id) {
    const s = find(id)
    const v: ImagingReaderStudyInfo = {
      studyId: s.id, patient: { name: 'Người dùng mô phỏng', birthYear: 1955, sex: null }, studyDate: s.studyDate, series: s.series,
      deidSummary: s.analysis ? { profile: 'mô phỏng', burnedInTextSuspected: false, defaced: false } : null,
      aiRuns: s.analysis ? [{ id: s.analysis.id, status: s.analysis.status, modelName: 'MÔ PHỎNG — không có mô hình', modelVersion: '0', intendedUse: 'clinician_decision_support_research', output: { tumourScore: 0.5, uncertainty: 0.1, regionVolumeMl: 1, topSlices: [70, 71, 72] }, completedAt: s.analysis.completedAt }] : [],
      disclaimer: DISCLAIMER, reviews: reviews.filter((r) => r.studyId === id).map(forReader).reverse(),
    }
    return later(v)
  },
  async sign(id, input) {
    find(id)
    const r = { id: `rv-${reviews.length + 1}`, studyId: id, aiRunId: input.aiRunId, providerName: PROVIDER.name, reviewerName: 'Bác sĩ mô phỏng', finding: input.finding, aiAgreement: input.aiAgreement, reportText: input.reportText, recommendation: input.recommendation ?? null, signedAt: now(), supersedesId: input.supersedesId ?? null }
    reviews.push(r)
    return later(forReader(r))
  },
  fhir: async (reviewId) => later({ resourceType: 'DiagnosticReport', id: reviewId, status: 'final', note: 'mô phỏng' }),
}
