import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Checkbox } from '@/components/ui/Controls'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { Icon } from '@/components/ui/Icon'

export default function DataAccessRequest() {
  const nav = useNavigate(); const q = useSvc(['dataRequests'], () => services.appointment.dataRequests()); const respond = useAct(services.appointment.respondDataRequest)
  const [sel, setSel] = useState<Record<string, boolean>>({}); const toast = (m: string) => m
  void toast
  return (
    <>
      <SubHeader title="Yêu cầu truy cập dữ liệu" back="/care/providers" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const r = all.find((x) => x.status === 'pending')
          if (!r) return <EmptyState icon="inbox" title="Không có yêu cầu nào đang chờ" body="Khi cơ sở y tế gửi yêu cầu, bạn sẽ thấy tại đây và quyết định chia sẻ." />
          const on = (id: string) => sel[id] ?? true
          return (<>
            <Card className="flex items-center gap-3"><div className="w-14 h-14 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name="person" className="text-[28px]" /></div><div><span className="font-label text-label-sm bg-soft-mint px-2 py-0.5 rounded-full">Bác sĩ đã xác thực</span><h2 className="font-title text-title-md mt-1">BS. CKII Lê Hoàng Nam</h2><p className="font-label text-label-md text-secondary-text">Khoa Tim mạch • BV Đại học Y Dược TP.HCM</p></div></Card>
            <Section title="Phạm vi dữ liệu yêu cầu (hồ sơ của Bố)"><div className="bg-card-surface border border-border-subtle rounded-xl px-4">{r.scopes.map((s) => <Checkbox key={s.id} checked={on(s.id)} onChange={(v) => setSel({ ...sel, [s.id]: v })} label={s.label} />)}</div>
              <p className="font-label text-label-md flex justify-between px-1"><span className="text-secondary-text">Thời hạn truy cập</span><span className="text-primary-dark">{r.days} ngày (tự động hết hạn)</span></p></Section>
            <div className="flex flex-col gap-2"><Button full disabled={respond.pending} onClick={async () => { const ok = await respond.run(r.id, true, r.scopes.filter((s) => on(s.id)).map((s) => s.id)); if (ok !== undefined) nav('/care/providers') }}>Chấp nhận chia sẻ</Button>
              <Button full variant="outline" onClick={async () => { await respond.run(r.id, false, []); nav('/care/providers') }}>Từ chối yêu cầu</Button></div></>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
