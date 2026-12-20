/**
 * B1 — PUSO Brain: các ca MRI não của tôi (Phase 43). Tải zip DICOM ở màn Hồ sơ (loại "Chẩn đoán hình ảnh"), rồi tạo ca từ hồ sơ đó.
 * Người dùng thấy trạng thái và kết quả bác sĩ đã ký; không thấy đầu ra AI.
 */
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button, LinkButton } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { RUN_STATUS, USER_NOTE } from '../labels'

export default function BrainStudies() {
  const q = useSvc(['imaging', 'list'], () => services.imaging.list())
  const recs = useSvc(['records', 'self', 'imaging'], () => services.record.list('self'))
  const create = useAct((recordId: string) => services.imaging.create(recordId), { success: 'Đã tạo ca MRI.' })
  return (
    <>
      <SubHeader title="MRI não (PUSO Brain)" back="/records" />
      <main className="px-page-margin flex flex-col gap-section">
        <p className="font-body text-body-md text-secondary-text">{USER_NOTE}</p>
        <QueryBoundary q={q}>{(items) => items.length === 0 ? (
          <EmptyState icon="neurology" title="Chưa có ca MRI nào" body="Tải ảnh MRI (tệp .zip chứa DICOM từ đĩa CD của bệnh viện) ở mục Hồ sơ, loại “Chẩn đoán hình ảnh”, rồi tạo ca ở đây." action={<LinkButton to="/records" variant="soft">Tới Hồ sơ</LinkButton>} />
        ) : (
          <ul className="flex flex-col gap-3" aria-label="Các ca MRI">
            {items.map((s) => (
              <li key={s.id}><Link to={`/brain/${s.id}`}><Card className="flex flex-col gap-1">
                <span className="font-title text-title-md">{s.title}{s.studyDate ? ` • ${s.studyDate}` : ''}</span>
                <span className="font-label text-label-sm text-secondary-text">
                  {s.reviews.length ? 'Đã có kết quả bác sĩ' : s.analysis ? RUN_STATUS[s.analysis.status] : s.shares.length ? 'Đã chia sẻ, chờ bác sĩ đọc' : 'Chưa chia sẻ với bác sĩ'}
                </span>
              </Card></Link></li>
            ))}
          </ul>
        )}</QueryBoundary>
        <QueryBoundary q={recs}>{(list) => {
          const zips = list.filter((r) => r.kind === 'imaging')
          return zips.length ? (
            <section className="flex flex-col gap-2" aria-label="Tạo ca từ hồ sơ ảnh">
              <h2 className="font-title text-title-md">Tạo ca từ hồ sơ chẩn đoán hình ảnh</h2>
              {zips.map((r) => <Button key={r.id} variant="outline" icon="add" onClick={() => void create.run(r.id)} disabled={create.pending}>{r.title}</Button>)}
            </section>
          ) : null
        }}</QueryBoundary>
        <LinkButton to="/brain/reader" variant="soft" icon="stethoscope">Dành cho bác sĩ đọc ảnh</LinkButton>
      </main>
    </>
  )
}
