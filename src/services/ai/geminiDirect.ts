/**
 * PUSO AI chạy trực tiếp trong app (bản APK offline): app gọi thẳng Gemini bằng khoá build vào app, không qua máy chủ PUSO.
 * Cùng các chốt chặn như máy chủ: (1) chặn dữ liệu cá nhân trong câu hỏi, (2) chỉ trả lời từ kho tài liệu đột quỵ có kèm nguồn,
 * (3) chỉ gửi số liệu ẩn danh đã làm tròn (không tên/SĐT/email/ngày sinh), (4) lọc đầu ra (không xác suất/chẩn đoán/liều thuốc/ngừng thuốc).
 * Khoá nằm trong file APK nên ai tải APK đều có thể lấy ra: dùng khoá riêng cho buổi demo, đặt hạn mức thấp và thu hồi sau khi chấm.
 */
import { NO_INFO_TEXT, PRIVACY_TEXT, EMERGENCY_TEXT, RAG_SYSTEM_PROMPT, cleanInput, detectEmergency, filterOutput } from './guardrails'
import { findPersonalData, roundMetric, assertOutboundClean, PrivacyViolation } from './privacy'

const DOCS = import.meta.glob('../../../backend/knowledge/stroke/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

interface Doc { title: string; source: string; text: string }
function parseDoc(raw: string, file: string): Doc {
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(raw)
  const meta = (k: string) => new RegExp(`^${k}:\\s*(.+)$`, 'mi').exec(fm?.[1] ?? '')?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''
  return { title: meta('title') || file.replace(/^.*\//, '').replace(/\.md$/, ''), source: meta('url') || meta('source'), text: raw.replace(fm?.[0] ?? '', '').trim() }
}
export const KNOWLEDGE: Doc[] = Object.entries(DOCS).map(([f, r]) => parseDoc(r, f))

export class AiOfflineError extends Error { readonly code = 'AI_OFFLINE'; constructor() { super('offline') } }
export class AiNoKeyError extends Error { readonly code = 'AI_UNAVAILABLE'; constructor() { super('no key') } }

const KEY = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim()
const MODELS = String(import.meta.env.VITE_GEMINI_MODEL ?? 'gemini-4-helium,gemini-3.8-flash,gemini-3.6-flash').split(',').map((s) => s.trim()).filter(Boolean)

export interface Vitals { sys?: number; dia?: number; hr?: number; spo2?: number }
const anonymousVitals = (v?: Vitals): string => {
  if (!v) return ''
  const parts = [v.sys && v.dia ? `huyết áp khoảng ${roundMetric('blood_pressure', v.sys)}/${roundMetric('blood_pressure', v.dia)} mmHg` : '', v.hr ? `nhịp tim khoảng ${roundMetric('heart_rate', v.hr)} lần/phút` : '', v.spo2 ? `SpO2 khoảng ${roundMetric('spo2', v.spo2)}%` : ''].filter(Boolean)
  return parts.length ? `SỐ LIỆU ẨN DANH (đã làm tròn, gần đây): ${parts.join('; ')}.` : ''
}

export interface Answer { id: string; text: string; links?: { label: string; to: string }[] }
const answer = (text: string, links?: Answer['links']): Answer => ({ id: `ai-${Math.random().toString(36).slice(2, 8)}`, text, links })

export async function askGeminiDirect(prompt: string, vitals?: Vitals): Promise<Answer> {
  const q = cleanInput(prompt)
  if (!q) return answer(NO_INFO_TEXT)
  if (findPersonalData(q).length > 0) return answer(PRIVACY_TEXT)
  if (detectEmergency(q)) return answer(EMERGENCY_TEXT)
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new AiOfflineError()
  if (!KEY) throw new AiNoKeyError()
  const docs = KNOWLEDGE.map((d, i) => `[${i + 1}] ${d.title}${d.source ? ` — ${d.source}` : ''}\n${d.text}`).join('\n\n')
  const vit = anonymousVitals(vitals)
  const system = RAG_SYSTEM_PROMPT
  const user = `TÀI LIỆU THAM KHẢO:\n${docs}\n\n${vit}\n\nCÂU HỎI: ${q}`
  try { assertOutboundClean([q, vit], [system, docs], { names: [], contacts: [] }) } catch (e) { if (e instanceof PrivacyViolation) return answer(PRIVACY_TEXT); throw e }
  let last: unknown = null
  for (const model of MODELS) {
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30_000)
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 4096 } }),
      }).finally(() => clearTimeout(t))
      if (!res.ok) throw new Error(`gemini http ${res.status}`)
      const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
      const raw = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim()
      if (!raw) throw new Error('gemini returned no text')
      const verdict = filterOutput(raw)
      if (verdict.flag === 'refused') return answer(verdict.text)
      const plain = verdict.text.replace(/\*\*|__|`/g, '').replace(/^\s*#{1,6}\s*/gm, '').replace(/^(\s*)\*\s+/gm, '$1- ').trim()
      if (plain.startsWith('Mình không có đủ thông tin')) return answer(NO_INFO_TEXT)
      const cited = [...new Set([...plain.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))].filter((n) => n >= 1 && n <= KNOWLEDGE.length).sort((a, b) => a - b)
      const sources = cited.map((n) => `[${n}] ${KNOWLEDGE[n - 1]!.title}${KNOWLEDGE[n - 1]!.source ? ` — ${KNOWLEDGE[n - 1]!.source}` : ''}`)
      return answer(sources.length ? `${plain}\n\nNguồn tham khảo:\n${sources.join('\n')}` : plain)
    } catch (e) { last = e }
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new AiOfflineError()
  throw last instanceof Error ? last : new Error('gemini failed')
}
