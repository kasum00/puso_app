/** 12d (máy chủ) — Việc nhờ người thân (Phase 35). Một YÊU CẦU, không phải ghi thay: người nhờ chọn một loại cố định; chỉ chủ dữ liệu trả lời; trả lời không ghi gì về sức khỏe hay cảm xúc. */
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Select } from '@/components/ui/Controls'
import { EmptyState, NoticeBanner, QueryBoundary } from '@/components/ui/States'
import { useAccess } from '@/hooks/useAccess'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import type { CareKind, CareRequestRow } from '@/types/domain'
import { CARE_KINDS, careKindLabel, CARE_STATUS } from '../careKinds'

const CONSENT_ID = 'lifestyle_family_checkin'

function Row({ r, actions }: { r: CareRequestRow; actions?: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="care-request">
      <div className="min-w-0"><p className="font-body text-body-lg text-dark-ink">{careKindLabel(r.kind)}</p>
        <p className="font-label text-label-sm text-secondary-text">{r.requesterName || r.memberName}{r.dueLabel ? ` • Hạn ${r.dueLabel}` : ''} • {r.createdLabel} • {CARE_STATUS[r.status]}</p></div>
      {actions}
    </li>
  )
}

function Received() {
  const q = useSvc(['care', 'received'], () => services.family.listCareRequests('received'))
  const consent = useSvc(['care', 'consent'], async () => (await services.consent.list()).find((c) => c.id === CONSENT_ID)?.granted === true)
  const answer = useAct((a: { id: string; status: 'done' | 'declined' }) => services.family.answerCareRequest(a.id, a.status), { success: 'Đã trả lời' })
  const enable = useAct(() => services.consent.set(CONSENT_ID, true), { success: 'Đã bật nhận yêu cầu từ người thân' })
  return (
    <Section title="Người thân nhờ bạn">
      <QueryBoundary q={consent}>{(on) => !on && (
        <NoticeBanner tone="missing" icon="lock" title="Bạn chưa bật nhận yêu cầu" body="Chỉ người thân bạn đã cấp quyền “Gửi yêu cầu & nhắc” mới gửi được, và chỉ khi bạn bật mục này. Bạn có thể tắt bất cứ lúc nào." />)}</QueryBoundary>
      <QueryBoundary q={consent}>{(on) => !on && <Button variant="outline" disabled={enable.pending} onClick={async () => { if (await enable.attempt()) void consent.refetch() }}>Bật nhận yêu cầu từ người thân</Button>}</QueryBoundary>
      <QueryBoundary q={q}>{(xs) => xs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Chưa có yêu cầu nào.</p> : (
        <Card><ul className="divide-y divide-border-subtle">{xs.map((r) => <Row key={r.id} r={r} actions={r.status === 'open' ? (
          <div className="flex gap-2"><Button disabled={answer.pending} aria-label={`Đã làm: ${careKindLabel(r.kind)}`} onClick={async () => { if (await answer.attempt({ id: r.id, status: 'done' })) void q.refetch() }}>Đã làm</Button>
            <Button variant="outline" disabled={answer.pending} aria-label={`Từ chối: ${careKindLabel(r.kind)}`} onClick={async () => { if (await answer.attempt({ id: r.id, status: 'declined' })) void q.refetch() }}>Từ chối</Button></div>) : undefined} />)}</ul></Card>)}</QueryBoundary>
      <p className="font-label text-label-sm text-secondary-text text-pretty">Đây chỉ là lời nhờ trong ứng dụng. “Đã làm” hay “Từ chối” là lựa chọn của bạn và không ghi gì về sức khỏe hay cảm xúc của bạn.</p>
    </Section>
  )
}

function Compose({ onSent }: { onSent: () => void }) {
  const members = useSvc(['family', 'members'], () => services.family.listMembers())
  const [member, setMember] = useState(''); const [kind, setKind] = useState<CareKind>('check_in')
  const send = useAct(services.family.sendCareRequest, { success: 'Đã gửi yêu cầu' })
  const ask = useAct(services.family.requestAccess, { success: 'Đã gửi đề nghị cấp quyền' })
  const { can, loading } = useAccess(member || 'self')
  const others = (members.data ?? []).filter((m) => m.id !== 'self')
  const allowed = !!member && !loading && can('care_requests')
  return (
    <Section title="Nhờ người thân">
      <Card className="flex flex-col gap-4">
        <Select label="Cho ai" value={member} onChange={(e) => setMember(e.target.value)}><option value="">Chọn người thân</option>{others.map((m) => <option key={m.id} value={m.id}>{m.relationLabel} — {m.fullName}</option>)}</Select>
        {member && !loading && !allowed && (
          <NoticeBanner tone="missing" icon="lock_person" title="Chưa được phép gửi" body="Người này chưa cấp cho bạn quyền “Gửi yêu cầu & nhắc”. Quyền xem dữ liệu không bao gồm quyền này." />)}
        {member && !loading && !allowed && <Button variant="outline" disabled={ask.pending} onClick={() => void ask.run(member, 'care_requests')}>Xin quyền gửi yêu cầu</Button>}
        <Select label="Việc cần nhờ" value={kind} onChange={(e) => setKind(e.target.value as CareKind)}>{CARE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</Select>
        <Button full disabled={!allowed || send.pending} onClick={async () => { if (await send.attempt({ memberId: member, kind })) onSent() }}>Gửi yêu cầu</Button>
        <p className="font-label text-label-sm text-secondary-text text-pretty">Bạn chỉ gửi được một lựa chọn có sẵn, không viết nội dung tự do. Người thân tự quyết định trả lời; PUSO không báo là đã liên lạc được hay đã làm xong.</p>
      </Card>
    </Section>
  )
}

function Sent({ refreshKey }: { refreshKey: number }) {
  const q = useSvc(['care', 'sent', refreshKey], () => services.family.listCareRequests('sent'))
  const cancel = useAct(services.family.cancelCareRequest, { success: 'Đã rút yêu cầu' })
  return (
    <Section title="Việc bạn đã nhờ">
      <QueryBoundary q={q}>{(xs) => xs.length === 0 ? <p className="font-body text-body-md text-secondary-text">Bạn chưa nhờ việc nào.</p> : (
        <Card><ul className="divide-y divide-border-subtle">{xs.map((r) => <Row key={r.id} r={{ ...r, requesterName: r.memberName }} actions={r.status === 'open' ? <Button variant="outline" disabled={cancel.pending} aria-label={`Rút yêu cầu: ${careKindLabel(r.kind)}`} onClick={async () => { if (await cancel.attempt(r.id)) void q.refetch() }}>Rút lại</Button> : undefined} />)}</ul></Card>)}</QueryBoundary>
    </Section>
  )
}

export default function CareRequests() {
  const [k, setK] = useState(0)
  return (
    <>
      <Received />
      <Compose onSent={() => setK((n) => n + 1)} />
      <Sent refreshKey={k} />
      <EmptyState icon="notifications_off" title="Chỉ trong ứng dụng" body="PUSO không gửi SMS hay thông báo đẩy cho các yêu cầu này." />
    </>
  )
}
