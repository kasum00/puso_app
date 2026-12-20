import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { companion, type ServiceItem } from '@/services/http/companion'
import { Note } from '../components/Bits'
import { FormError, Live, useAct, useLive, vnd, when } from '../live'

const KIND: Record<ServiceItem['kind'], string> = { plan: 'Gói theo dõi', workshop: 'Lớp học, hội thảo', accessory: 'Phụ kiện', band_deposit: 'Đặt cọc vòng tay' }

/** Dịch vụ do PUSO công bố trên máy chủ (giá thật, không có giá mẫu). Ứng dụng chưa thu tiền: gửi yêu cầu, PUSO liên hệ lại. */
export default function Services() {
  const s = useLive(['services'], companion.services)
  const o = useLive(['orders'], companion.orders)
  const order = useAct((id: string) => companion.order(id), [['orders']])
  return (
    <>
      <SubHeader title="Dịch vụ PUSO" subtitle="Gói, lớp học, phụ kiện" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={s} isEmpty={(d) => d.length === 0} empty="PUSO chưa công bố dịch vụ nào.">
          {(d) => d.map((x) => (
            <div key={x.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 flex items-center gap-3">
              <div className="flex-1"><p className="font-label text-label-sm text-secondary-text">{KIND[x.kind]}</p><p className="font-title text-title-md">{x.title}</p><p className="font-label text-label-md text-secondary-text">{x.description}</p></div>
              <div className="flex flex-col items-end gap-1"><span className="font-metric tabular-nums">{vnd(x.priceVnd)}</span><Button variant="outline" disabled={order.busy} onClick={() => void order.run(x.id)}>Gửi yêu cầu</Button></div>
            </div>))}
        </Live>
        <FormError text={order.error} />
        <Note>Ứng dụng chưa có thanh toán. Sau khi gửi yêu cầu, nhân viên PUSO liên hệ để xác nhận.</Note>
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Yêu cầu của tôi</h2>
          <Live q={o} isEmpty={(d) => d.length === 0} empty="Chưa gửi yêu cầu nào.">
            {(d) => <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{d.map((x) => <li key={x.id} className="p-3"><p className="font-title text-title-md">{x.title}</p><p className="font-label text-label-md text-secondary-text">{vnd(x.priceVnd)} • {x.status === 'requested' ? 'đã gửi, chờ PUSO liên hệ' : x.status} • {when(x.createdAt)}</p></li>)}</ul>}
          </Live>
        </section>
      </main>
    </>
  )
}
