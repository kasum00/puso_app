/** R2 — Một nhóm của hồ sơ nguy cơ. Câu hỏi có/không luôn có "Không rõ" (khác với "chưa trả lời"). Mỗi lần lưu là một ghi nhận có ngày; không ghi đè. */
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Controls'
import { BottomSheet } from '@/components/ui/Overlays'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { cn } from '@/utils/format'
import type { RiskAnswerInput, RiskVarInfo } from '@/types/domain'
import { YESNO_VALUES, toCanonical, type RiskVar } from '../catalog'
import { GROUPS, OPTION_LABEL, ORIGIN_LABEL, fmtDay, isGroup, statusText, varsOf } from '../labels'

interface Draft { valueCode?: string; valueNum?: string; unit?: string; observedOn?: string }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())

function Chips({ v, value, onPick }: { v: RiskVar; value?: string; onPick: (c: string) => void }) {
  const opts = v.input?.kind === 'yesno' ? YESNO_VALUES : v.input?.kind === 'code' ? v.input.options : []
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={v.label}>
      {opts.map((c) => { const on = value === c; return (
        <button key={c} type="button" aria-pressed={on} onClick={() => onPick(c)} className={cn('min-h-[48px] px-4 rounded-full border font-label text-label-lg cursor-pointer inline-flex items-center gap-1', on ? 'bg-soft-mint text-primary-dark border-primary-deep-teal' : 'bg-card-surface border-border-subtle text-dark-ink')}>
          {on && <span aria-hidden>✓</span>}{OPTION_LABEL[c] ?? c}</button>) })}
    </div>
  )
}

function Row({ v, cur, draft, setDraft, onExplain, error }: { v: RiskVar; cur?: RiskVarInfo; draft: Draft; setDraft: (d: Draft) => void; onExplain: () => void; error?: string }) {
  const editable = v.source === 'observation'
  const origin = cur?.origin ? `${ORIGIN_LABEL[cur.origin]}${cur.observedOn ? ` • ${fmtDay(cur.observedOn)}` : ''}` : ''
  return (
    <Card className="flex flex-col gap-3" data-testid={`risk-var-${v.code}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="font-title text-title-md text-dark-ink text-pretty">{v.no}. {v.label}</h2>
          <p className="font-body text-body-md text-secondary-text" data-testid={`risk-value-${v.code}`}>{cur ? statusText(cur) : 'Chưa có'}</p>
          {origin && <p className="font-label text-label-sm text-secondary-text">{origin}</p>}</div>
        <Button variant="ghost" className="px-3 shrink-0" onClick={onExplain}>Đây là gì?</Button>
      </div>
      {editable && (v.input?.kind === 'num' ? (
        <div className="grid grid-cols-2 gap-2">
          <Input label={`Giá trị (${draft.unit ?? v.input.unit})`} inputMode="decimal" value={draft.valueNum ?? ''} error={error} onChange={(e) => setDraft({ ...draft, valueNum: e.target.value })} />
          {v.input.altUnits ? <Select label="Đơn vị" value={draft.unit ?? v.input.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })}>{[v.input.unit, ...Object.keys(v.input.altUnits)].map((u) => <option key={u} value={u}>{u}</option>)}</Select> : <span />}
          <Input label="Ngày xét nghiệm/đo" type="date" max={today()} value={draft.observedOn ?? ''} onChange={(e) => setDraft({ ...draft, observedOn: e.target.value })} />
        </div>
      ) : <Chips v={v} value={draft.valueCode ?? (typeof cur?.value === 'string' ? cur.value : undefined)} onPick={(c) => setDraft({ ...draft, valueCode: c })} />)}
      {!editable && v.source === 'account' && <p className="font-label text-label-sm text-secondary-text">Sửa trong Thông tin cá nhân.</p>}
      {!editable && v.source === 'measurements' && <p className="font-label text-label-sm text-secondary-text">Lấy từ số đo của vòng tay hoặc số đo bạn nhập tay; lưu theo thời gian.</p>}
      {!editable && v.source === 'lifestyle' && <p className="font-label text-label-sm text-secondary-text">Ghi bữa ăn và thói quen ở mục Lối sống.</p>}
    </Card>
  )
}

export default function RiskProfileGroup() {
  const { group = '' } = useParams(); const nav = useNavigate()
  const q = useSvc(['risk-profile', 'self'], () => services.riskProfile.get('self'))
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}); const [errors, setErrors] = useState<Record<string, string>>({})
  const [explain, setExplain] = useState<RiskVar | null>(null)
  const ex = useSvc(['risk-explain', explain?.code], () => services.riskProfile.explain(explain?.code ?? ''), { enabled: !!explain })
  const save = useAct(services.riskProfile.answer, { success: 'Đã lưu vào hồ sơ nguy cơ' })
  if (!isGroup(group)) return <><SubHeader title="Hồ sơ nguy cơ dài hạn" back="/profile/risk-profile" /><main className="px-page-margin"><ErrorState message="Không có nhóm này." /></main></>
  const meta = GROUPS.find((g) => g.id === group)
  const vars = varsOf(group).filter((v) => v.source !== 'label')

  const submit = async () => {
    const items: RiskAnswerInput[] = []; const errs: Record<string, string> = {}
    for (const v of vars) {
      const d = drafts[v.code]; if (!d || v.source !== 'observation') continue
      if (v.input?.kind === 'num') {
        if (!d.valueNum?.trim()) continue
        const n = Number(d.valueNum.replace(',', '.')); const unit = d.unit && d.unit !== v.input.unit ? d.unit : undefined
        const r = toCanonical(v.code, n, unit)
        if (!r.ok) { errs[v.code] = r.reason === 'unit' ? 'Đơn vị không được hỗ trợ.' : 'Giá trị nằm ngoài giới hạn nhập liệu. Kiểm tra lại số và đơn vị.'; continue }
        items.push({ varCode: v.code, valueNum: n, ...(unit ? { unit } : {}), ...(d.observedOn ? { observedOn: d.observedOn } : {}) })
      } else if (d.valueCode) items.push({ varCode: v.code, valueCode: d.valueCode })
    }
    setErrors(errs)
    if (Object.keys(errs).length || !items.length) return
    if (await save.attempt(items)) { setDrafts({}); nav('/profile/risk-profile') }
  }
  return (
    <>
      <SubHeader title={meta?.label ?? 'Hồ sơ nguy cơ'} back="/profile/risk-profile" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(p) => (<>
          {vars.map((v) => <Row key={v.code} v={v} cur={p.vars.find((x) => x.code === v.code)} draft={drafts[v.code] ?? {}} error={errors[v.code]} setDraft={(d) => setDrafts((s) => ({ ...s, [v.code]: d }))} onExplain={() => setExplain(v)} />)}
          {vars.some((v) => v.source === 'observation') && <Button full disabled={save.pending} onClick={submit}>Lưu câu trả lời</Button>}
          <p className="font-label text-label-sm text-secondary-text text-pretty">Thông tin do bạn nhập, chưa được cơ sở y tế xác minh. Mỗi lần lưu là một ghi nhận mới có ngày; câu trả lời cũ vẫn được giữ trong lịch sử.</p>
        </>)}</QueryBoundary>
      </main>
      <BottomSheet open={!!explain} onClose={() => setExplain(null)} title={explain?.label ?? ''}>
        <p className="font-body text-body-md text-pretty" data-testid="risk-explain-text">{ex.data?.text ?? (ex.isError ? explain?.explain : 'Đang tải…')}</p>
        {ex.data && <p className="font-label text-label-sm text-secondary-text mt-2">{ex.data.source === 'local_model' ? 'Giải thích do mô hình chạy trên máy chủ PUSO tạo. ' : ''}{ex.data.disclaimer}</p>}
      </BottomSheet>
    </>
  )
}
