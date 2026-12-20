import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { companion, eco, type Council as C } from '@/services/http/companion'
import type { MemberId } from '@/types/domain'
import { FormError, LIVE, Live, NoServer, useAct, useLive, when } from '@/features/plus/live'
import { AGENTS, type AgentId } from '../engine/council'
import { MemberSelect, apiId } from '../kitchenShared'

const SEV: Record<string, string> = { act: 'bg-urgent-surface text-on-urgent-surface', watch: 'bg-attention-surface text-on-attention-surface', info: 'bg-soft-mint text-on-soft-mint' }
const STATUS: Record<C['status'], string> = { pending: 'Chờ bác sĩ duyệt', approved: 'Bác sĩ đã duyệt', edited: 'Bác sĩ đã sửa và duyệt', rejected: 'Bác sĩ không duyệt' }
const day = (d: string) => d.split('-').reverse().slice(0, 2).join('/')

/** Phần dành cho bác sĩ phụ trách: máy chủ chỉ nhận quyết định của bác sĩ đã xác minh mà người bệnh chọn. */
function Decide({ c }: { c: C }) {
  const [text, setText] = useState(c.proposedAction?.text ?? ''); const [note, setNote] = useState('')
  const go = useAct((d: 'approved' | 'edited' | 'rejected') => eco.decide(c.id, { decision: d, ...(d === 'edited' ? { finalText: text.trim() } : {}), ...(note.trim() ? { doctorNote: note.trim() } : {}) }), [['council']])
  const changed = text.trim() !== (c.proposedAction?.text ?? '')
  return (
    <details className="border-t border-border-subtle pt-2">
      <summary className="cursor-pointer font-label text-label-lg min-h-[32px]">Dành cho bác sĩ phụ trách</summary>
      <div className="flex flex-col gap-2 mt-2">
        <label className="flex flex-col gap-1 font-label text-label-md">Lời gửi gia đình<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className="rounded-lg border border-border-subtle p-3 text-[16px]" /></label>
        <label className="flex flex-col gap-1 font-label text-label-md">Ghi chú của bác sĩ<input value={note} onChange={(e) => setNote(e.target.value)} className="min-h-[48px] rounded-lg border border-border-subtle px-3 text-[16px]" /></label>
        <div className="grid grid-cols-2 gap-2">
          <Button icon="check" disabled={go.busy || !text.trim()} onClick={() => void go.run(changed ? 'edited' : 'approved').catch(() => undefined)}>Duyệt và gửi</Button>
          <Button variant="outline" icon="close" disabled={go.busy} onClick={() => void go.run('rejected').catch(() => undefined)}>Từ chối</Button>
        </div>
        <FormError text={go.error} />
      </div>
    </details>
  )
}

function Review({ c }: { c: C }) {
  return (
    <article className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
      <div className="flex justify-between gap-2"><h2 className="font-title text-title-md">Tuần {day(c.periodStart)} tới {day(c.periodEnd)}</h2><span className="font-label text-label-md text-secondary-text">{STATUS[c.status]}</span></div>
      {c.message && <p className="font-body text-body-lg bg-stable-surface text-on-stable-surface rounded-lg p-3">{c.message}</p>}
      {c.findings ? <>
        {c.findings.length === 0 ? <p className="font-body text-body-md text-secondary-text">Không có nhận định nào đủ dẫn chứng tuần này.</p> : c.findings.map((f) => (
          <div key={f.id} className={`rounded-lg p-2 ${SEV[f.severity] ?? SEV.info}`}>
            <p className="font-label text-label-sm flex items-center gap-1"><Icon name="smart_toy" className="text-[1rem]" />{AGENTS[f.agent as AgentId]?.name ?? f.agent}</p>
            <p className="font-body text-body-md">{f.claim}</p>
            <p className="font-label text-label-sm">Dẫn chứng: {f.evidence.map((e) => e.label).join('; ')}</p></div>))}
        {Array.isArray(c.dropped) && c.dropped.length > 0 && <details className="font-label text-label-md"><summary className="cursor-pointer min-h-[32px]">Đã loại {c.dropped.length} nhận định không có dẫn chứng</summary>
          <ul className="list-disc pl-5">{(c.dropped as { id: string; claim: string; reason: string }[]).map((d) => <li key={d.id}>"{d.claim}": {d.reason}</li>)}</ul></details>}
        {c.proposedAction && <p className="font-body text-body-md bg-ai-surface border border-ai-border rounded-lg p-3"><b>Một hành động đề xuất:</b> {c.proposedAction.text}</p>}
        {c.status === 'pending' && <Decide c={c} />}
      </> : c.status === 'pending' && <p className="font-body text-body-md text-secondary-text">Nội dung chỉ hiện với gia đình sau khi bác sĩ duyệt.</p>}
      {c.decidedAt && <p className="font-label text-label-sm text-secondary-text">Quyết định lúc {when(c.decidedAt)}</p>}
    </article>
  )
}

/** Hội đồng AI có bác sĩ: các agent đọc dữ liệu 7 ngày trên máy chủ, câu không có dẫn chứng bị loại, một hành động đề xuất, bác sĩ duyệt rồi gia đình mới thấy. */
export default function Council() {
  const [member, setMember] = useState<MemberId>('self')
  const list = useLive(['council', member], () => eco.councils(apiId(member)))
  const ask = useAct(() => eco.requestCouncil(apiId(member)), [['council']])
  const consent = useAct(() => companion.grant('ai_analysis'))
  const needConsent = ask.error !== null && member === 'self'
  const run = () => void ask.run().catch(() => undefined)
  return (
    <>
      <SubHeader title="Hội đồng AI có bác sĩ" subtitle="Tổng hợp tuần, bác sĩ duyệt trước" back="/eco" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="bg-dark-ink text-white rounded-xl p-4 flex flex-col gap-2">
          <p className="font-title text-title-lg">Bác sĩ là trung tâm</p>
          <p className="font-body text-body-md text-white/80">Mỗi agent chỉ đọc phần dữ liệu của mình trong 7 ngày và phải dẫn chứng bằng bản ghi có thật. Câu nào không có dẫn chứng bị loại. Không gì tới gia đình trước khi bác sĩ duyệt.</p>
        </section>
        {!LIVE ? <NoServer /> : <>
          <MemberSelect value={member} onChange={setMember} />
          <Button icon="groups" disabled={ask.busy} onClick={run}>Lập bản tổng hợp tuần này</Button>
          <FormError text={ask.error} />
          {needConsent && /đồng ý/.test(ask.error ?? '') && <Button variant="outline" disabled={consent.busy} onClick={() => void consent.run().then(run).catch(() => undefined)}>Đồng ý cho PUSO phân tích dữ liệu của tôi</Button>}
          <Live q={list} isEmpty={(d) => d.length === 0} empty="Chưa có bản tổng hợp nào.">{(d) => <>{d.map((c) => <Review key={c.id} c={c} />)}</>}</Live>
        </>}
      </main>
    </>
  )
}
