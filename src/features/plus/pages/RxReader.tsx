import { SubHeader } from '@/components/layout/AppHeader'
import { services } from '@/services'
import { Note, SafetyLine, Tile } from '../components/Bits'
import { Live, useLive } from '../live'

/** Đơn thuốc → thuốc của tôi: ảnh đơn lưu vào hồ sơ, mô hình chạy trên máy chủ PUSO đọc và ĐỀ XUẤT, người dùng xác nhận từng dòng, rồi thêm lịch uống. */
export default function RxReader() {
  const meds = useLive(['meds'], () => services.medication.list('self'))
  return (
    <>
      <SubHeader title="Đọc đơn thuốc" subtitle="Ảnh đơn → đề xuất → bạn xác nhận" back="/medications" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="flex flex-col gap-3">
          <Tile to="/records/upload" icon="photo_camera" title="1. Chụp hoặc tải ảnh đơn thuốc" body="Ảnh lưu trong hồ sơ y tế của bạn, không gửi ra ngoài PUSO" />
          <Tile to="/records" icon="document_scanner" title="2. Mở đơn và bấm “Đọc chỉ số”" body="Mô hình của PUSO đề xuất; dòng nào không chắc thì để trống" />
          <Tile to="/medications/new" icon="medication" title="3. Thêm thuốc và giờ uống" body="Chỉ những gì bạn đã kiểm tra với đơn của bác sĩ" />
          <Note>PUSO không tự thêm thuốc, không đổi liều, không gợi ý thuốc. Đọc giấy tờ cần bạn đồng ý “Đọc giấy tờ y tế bằng mô hình của PUSO”.</Note>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Thuốc đang dùng</h2>
          <Live q={meds} isEmpty={(d) => d.length === 0} empty="Chưa có thuốc nào trong lịch.">
            {(d) => <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{d.map((x) => <li key={x.id} className="p-3"><p className="font-title text-title-md">{x.name} {x.dose}</p><p className="font-label text-label-md text-secondary-text">{x.slot}{x.mealNote ? ` • ${x.mealNote}` : ''}</p></li>)}</ul>}
          </Live>
        </section>
        <SafetyLine />
      </main>
    </>
  )
}
