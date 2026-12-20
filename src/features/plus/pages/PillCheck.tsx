import { SubHeader } from '@/components/layout/AppHeader'
import { services } from '@/services'
import { Note, SafetyLine } from '../components/Bits'
import { Live, useLive } from '../live'

/** Nhận diện viên thuốc qua ảnh: mô hình chưa đủ tin cậy nên CHƯA bật. Màn hình chỉ cho xem lại thuốc trong lịch của chính người dùng. */
export default function PillCheck() {
  const meds = useLive(['meds'], () => services.medication.list('self'))
  return (
    <>
      <SubHeader title="Kiểm tra viên thuốc" subtitle="Đối chiếu với lịch thuốc của bạn" back="/rx" />
      <main className="px-page-margin flex flex-col gap-section">
        <div className="rounded-xl bg-missing-surface text-on-missing-surface p-4 font-body text-body-md">Nhận diện viên thuốc bằng ảnh <b>chưa được triển khai</b>: mô hình nghiên cứu chưa đủ chính xác để dùng cho người bệnh. Hãy đối chiếu tên thuốc trên vỉ với danh sách dưới đây hoặc hỏi dược sĩ.</div>
        <Live q={meds} isEmpty={(d) => d.length === 0} empty="Chưa có thuốc nào trong lịch.">
          {(d) => <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{d.map((x) => <li key={x.id} className="p-3"><p className="font-title text-title-md">{x.name} {x.dose}</p><p className="font-label text-label-md text-secondary-text">{x.slot}</p></li>)}</ul>}
        </Live>
        <Note>Không chắc viên thuốc là gì thì đừng uống; mang vỉ thuốc tới nhà thuốc hoặc hỏi bác sĩ kê đơn.</Note>
        <SafetyLine />
      </main>
    </>
  )
}
