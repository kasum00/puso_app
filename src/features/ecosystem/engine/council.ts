/**
 * Hội đồng AI có bác sĩ (human-in-the-loop). Mỗi agent chỉ đọc phần dữ liệu của mình và PHẢI dẫn chứng bằng bản ghi có thật.
 * Agent Kiểm chứng loại mọi nhận định không có dẫn chứng (chống "ảo giác"); Điều phối chỉ đề xuất MỘT hành động;
 * không gì gửi tới gia đình trước khi bác sĩ duyệt. Bản demo chạy các agent theo luật xác định; bản thật dùng LLM với công cụ chỉ-đọc,
 * đầu ra theo schema, và vẫn qua cùng bước kiểm chứng + bác sĩ.
 */
export type AgentId = 'vitals' | 'meds' | 'nutrition' | 'movement' | 'draft_llm'
export interface Evidence { ref: string; label: string }
export interface Finding { id: string; agent: AgentId; claim: string; evidence: Evidence[]; severity: 'info' | 'watch' | 'act'; proposal?: Proposal }
export interface Proposal { kind: 'safety' | 'clinician' | 'medication' | 'nutrition' | 'movement'; text: string }
export interface CaseData {
  member: { name: string; age: number; conditions: string[] }
  bp: { ref: string; date: string; sys: number; dia: number }[]; baselineSys: number; doctorSysMax?: number
  doses: { ref: string; date: string; med: string; taken: boolean }[]
  meals: { ref: string; date: string; sodiumMg: number }[]
  chairStand?: { ref: string; date: string; score: number; below?: boolean }
  falls: { ref: string; date: string }[]; steps: { ref: string; date: string; steps: number }[]
}
export const AGENTS: Record<AgentId, { name: string; role: string }> = {
  vitals: { name: 'Agent Sinh hiệu', role: 'So sánh số đo với mức nền cá nhân và khoảng bác sĩ đặt' },
  meds: { name: 'Agent Thuốc', role: 'Tuân thủ theo từng thuốc, cữ bỏ lỡ, thời điểm' },
  nutrition: { name: 'Agent Dinh dưỡng', role: 'Natri và năng lượng từ bữa ăn đã ghi, theo giới hạn WHO' },
  movement: { name: 'Agent Vận động & té ngã', role: 'Bước chân, bài STEADI, sự kiện té ngã từ vòng tay' },
  draft_llm: { name: 'Bản nháp mô hình ngôn ngữ', role: 'Viết nháp tóm tắt; mọi câu phải qua kiểm chứng' },
}

export function runAgents(d: CaseData): Finding[] {
  const out: Finding[] = []
  const hi = d.bp.filter((b) => b.sys > d.baselineSys + 10)
  if (hi.length) out.push({ id: 'v1', agent: 'vitals', severity: 'watch', claim: `${hi.length}/${d.bp.length} buổi sáng huyết áp tâm thu cao hơn mức nền (${d.baselineSys}) trên 10 mmHg`, evidence: hi.map((b) => ({ ref: b.ref, label: `${b.date}: ${b.sys}/${b.dia}` })) })
  const over = d.doctorSysMax !== undefined ? d.bp.filter((b) => b.sys > (d.doctorSysMax as number)) : []
  if (over.length) out.push({ id: 'v2', agent: 'vitals', severity: 'act', claim: `${over.length} lần vượt khoảng bác sĩ đặt (tâm thu > ${d.doctorSysMax})`, evidence: over.map((b) => ({ ref: b.ref, label: `${b.date}: ${b.sys}` })), proposal: { kind: 'clinician', text: 'Hẹn bố tái khám sớm hơn lịch để bác sĩ xem lại huyết áp; mang theo máy đo và danh sách thuốc' } })
  const missed = d.doses.filter((x) => !x.taken)
  if (missed.length) {
    const byMed = [...new Set(missed.map((m) => m.med))].map((m) => `${m} (${missed.filter((x) => x.med === m).length})`).join(', ')
    out.push({ id: 'm1', agent: 'meds', severity: missed.length >= 2 ? 'act' : 'watch', claim: `Bỏ lỡ ${missed.length}/${d.doses.length} cữ: ${byMed}`, evidence: missed.map((x) => ({ ref: x.ref, label: `${x.date}: ${x.med}` })), proposal: { kind: 'medication', text: 'Bật bậc nhắc giọng người thân cho cữ hay quên và nhờ người chăm sóc xác nhận' } })
    const nextHigh = missed.filter((x) => hi.some((b) => b.date === x.date))
    if (nextHigh.length) out.push({ id: 'm2', agent: 'meds', severity: 'watch', claim: 'Các ngày bỏ lỡ thuốc trùng với ngày huyết áp sáng cao (tương quan, chưa phải nhân quả)', evidence: nextHigh.map((x) => ({ ref: x.ref, label: `${x.date}: ${x.med}` })) })
  }
  const salty = d.meals.filter((m) => m.sodiumMg > 2000)
  if (salty.length) out.push({ id: 'n1', agent: 'nutrition', severity: 'watch', claim: `${salty.length} ngày natri ước tính vượt giới hạn chung của WHO (2.000 mg)`, evidence: salty.map((m) => ({ ref: m.ref, label: `${m.date}: ${m.sodiumMg} mg` })), proposal: { kind: 'nutrition', text: 'Gợi ý món ít muối cho bữa tối, giảm nước chấm và nước dùng' } })
  if (d.chairStand?.below) out.push({ id: 'mv1', agent: 'movement', severity: 'act', claim: `Bài đứng lên ngồi xuống 30 giây: ${d.chairStand.score} lần, dưới mức trung bình theo STEADI`, evidence: [{ ref: d.chairStand.ref, label: `${d.chairStand.date}: ${d.chairStand.score} lần` }], proposal: { kind: 'safety', text: 'Mời bố tới khám đánh giá nguy cơ té ngã; trong lúc chờ, chỉ tập thăng bằng khi có người đứng cạnh' } })
  if (d.falls.length) out.push({ id: 'mv2', agent: 'movement', severity: 'act', claim: `${d.falls.length} sự kiện nghi té ngã`, evidence: d.falls.map((f) => ({ ref: f.ref, label: f.date })), proposal: { kind: 'safety', text: 'Bác sĩ xem lại sự kiện té ngã' } })
  // Bản nháp LLM: có một câu KHÔNG có dẫn chứng để minh họa bước kiểm chứng loại bỏ.
  out.push({ id: 'd1', agent: 'draft_llm', severity: 'info', claim: 'Bệnh nhân có tiền sử đột quỵ nhẹ năm ngoái', evidence: [] })
  out.push({ id: 'd2', agent: 'draft_llm', severity: 'info', claim: 'Tuần này bố uống thuốc chưa đều và huyết áp sáng cao hơn thường lệ', evidence: [...missed.slice(0, 1), ...hi.slice(0, 1)].map((x) => ({ ref: x.ref, label: x.date })) })
  return out
}

/** Kiểm chứng: giữ nhận định có ít nhất một dẫn chứng trỏ tới bản ghi tồn tại; còn lại bị loại, có lý do. */
export function verify(fs: Finding[], d: CaseData) {
  const refs = new Set([...d.bp, ...d.doses, ...d.meals, ...d.falls, ...d.steps, ...(d.chairStand ? [d.chairStand] : [])].map((x) => x.ref))
  const kept: Finding[] = []; const dropped: { f: Finding; reason: string }[] = []
  for (const f of fs) {
    if (!f.evidence.length) { dropped.push({ f, reason: 'Không có bản ghi nào chứng minh' }); continue }
    const bad = f.evidence.filter((e) => !refs.has(e.ref))
    if (bad.length) { dropped.push({ f, reason: `Dẫn chứng không tồn tại: ${bad.map((b) => b.ref).join(', ')}` }); continue }
    kept.push(f)
  }
  return { kept, dropped }
}

const PRIORITY: Proposal['kind'][] = ['safety', 'clinician', 'medication', 'nutrition', 'movement']
/** Điều phối: chọn MỘT hành động theo thứ tự an toàn > bác sĩ > thuốc > dinh dưỡng > vận động. */
export function coordinate(kept: Finding[]) {
  const withP = kept.filter((f) => f.proposal)
  for (const k of PRIORITY) { const f = withP.find((x) => x.proposal?.kind === k); if (f) return { action: f.proposal as Proposal, basedOn: f.id, others: withP.filter((x) => x !== f).map((x) => x.proposal as Proposal) } }
  return { action: { kind: 'movement' as const, text: 'Tiếp tục theo dõi, chưa cần hành động mới' }, basedOn: undefined, others: [] }
}
/** Mức đủ dữ liệu (không phải điểm sức khỏe): tỷ lệ nguồn dữ liệu có bản ghi trong tuần. */
export function completeness(d: CaseData) {
  const parts = [d.bp.length > 0, d.doses.length > 0, d.meals.length > 0, !!d.chairStand, d.steps.length > 0]
  return Math.round((parts.filter(Boolean).length / parts.length) * 100)
}
