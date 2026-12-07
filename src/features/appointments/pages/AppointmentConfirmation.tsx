import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { ErrorState } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { fmtVnd } from '@/utils/format'
import { patientLabel } from '@/utils/appointments'

const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
export default function AppointmentConfirmation() {
  const { appointmentId = '' } = useParams(); const [sp] = useSearchParams(); const nav = useNavigate()
  const draft = appointmentId === 'draft'
  const docs = useSvc(['doctors'], () => services.appointment.doctors()); const hs = useSvc(['providers'], () => services.appointment.providers())
  const existing = useSvc(['appointment', appointmentId], () => (draft ? Promise.reject(new Error('draft')) : services.appointment.getAppointment(appointmentId)))
  const book = useAct(services.appointment.book, { success: apiMode === 'http' ? 'Đã gửi yêu cầu đặt lịch — chờ cơ sở xác nhận' : 'Đã đặt lịch khám thành công' })
  const patient = draft ? sp.get('patient') ?? 'self' : existing.data?.patientId ?? 'self'
  const doctorId = draft ? sp.get('doctor') ?? '' : existing.data?.doctorId ?? ''
  const dateISO = draft ? sp.get('date') ?? '' : existing.data?.dateISO ?? ''; const time = draft ? sp.get('time') ?? '' : existing.data?.time ?? ''
  const d = docs.data?.find((x) => x.id === doctorId); const h = hs.data?.find((x) => x.id === d?.hospitalId)
  if (!draft && existing.isError) return <><SubHeader title="Xác nhận lịch khám" back="/appointments" /><main className="px-page-margin"><ErrorState message="Không tìm thấy lịch hẹn." /></main></>
  if (draft && (!dateISO || !time || !d)) return <><SubHeader title="Xác nhận lịch khám" back="/care/doctors" /><main className="px-page-margin"><ErrorState message="Thiếu thông tin đặt lịch. Hãy chọn lại ngày giờ." /></main></>
  const dt = new Date(dateISO + 'T00:00:00'); const dateLabel = Number.isNaN(dt.getTime()) ? existing.data?.dateLabel ?? '' : `${WD[dt.getDay()]}, ${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`
  const confirm = async () => { if (await book.attempt({ patientId: patient, doctorId, dateISO, dateLabel, time, reason: `Khám ${d?.specialty ?? ''}`.trim() })) nav('/appointments') }
  return (
    <>
      <SubHeader title={draft ? 'Xác nhận lịch khám' : 'Chi tiết lịch khám'} onBack={() => nav(-1)} />
      <main className="px-page-margin flex flex-col gap-section">
        <dl className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">
          {[['Người khám', patientLabel(patient)], ['Bác sĩ & Chuyên khoa', `${d?.name ?? ''} • ${d?.specialty ?? ''}`], ['Bệnh viện', `${h?.name ?? ''} (${h?.address.split(',').slice(0, 2).join(',') ?? ''})`], ['Thời gian', `${dateLabel} • ${time}`], ...(!draft && existing.data && apiMode === 'http' ? [['Trạng thái', existing.data.status === 'pending' ? 'Chờ cơ sở xác nhận (chưa phải lịch đã xác nhận)' : existing.data.status === 'upcoming' ? 'Cơ sở đã xác nhận' : existing.data.status === 'completed' ? 'Đã hoàn thành' : 'Đã hủy hoặc không được nhận']] : []), ...(apiMode === 'http' ? [] : [['Phí khám dự kiến (thanh toán tại viện)', fmtVnd(d?.feeVnd ?? 0)]])].map(([k, v]) => <div key={k} className="p-4"><dt className="font-label text-label-sm text-secondary-text">{k}</dt><dd className="font-title text-title-md">{v}</dd></div>)}</dl>
        <div className="bg-soft-mint rounded-lg p-3 flex gap-2"><Icon name="notifications_active" className="text-primary-deep-teal" /><p className="font-label text-label-md text-on-soft-mint">{apiMode === 'http' ? 'Đây mới là yêu cầu đặt lịch. Lịch chỉ được xác nhận khi cơ sở y tế phản hồi; PUSO không tự xác nhận thay cơ sở.' : 'PUSO sẽ nhắc lịch trước giờ khám 24 giờ và 2 giờ (mô phỏng).'}</p></div>
        {draft ? <Button full disabled={book.pending} onClick={() => void confirm()}>{apiMode === 'http' ? 'Gửi yêu cầu đặt lịch' : 'Xác nhận đặt lịch'}</Button> : <LinkButton to="/appointments" full>Xem quản lý lịch khám</LinkButton>}
      </main>
    </>
  )
}
