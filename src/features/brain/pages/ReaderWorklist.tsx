/** B3 — Danh sách ca chờ đọc của bác sĩ (Phase 43). Chỉ người đọc ảnh đã xác minh của một cơ sở mới xem được (backend kiểm tra mỗi lần gọi). */
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Card } from '@/components/ui/Card'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { RUN_STATUS } from '../labels'
import type { ImagingRunStatus } from '@/types/domain'

export default function ReaderWorklist() {
  const q = useSvc(['imaging', 'worklist'], () => services.imaging.worklist())
  return (
    <>
      <SubHeader title="Ca MRI chờ đọc" back="/brain" />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(w) => (<>
          <p className="font-label text-label-md text-secondary-text">Cơ sở: {w.provider.name}</p>
          {w.items.length === 0 ? <EmptyState icon="inbox" title="Không có ca nào" body="Khi người bệnh chia sẻ ca MRI với cơ sở của bạn, ca đó sẽ hiện ở đây." /> : (
            <ul className="flex flex-col gap-3" aria-label="Danh sách ca chờ đọc">
              {w.items.map((it) => (
                <li key={it.studyId}><Link to={`/brain/reader/${it.studyId}`}><Card className="flex flex-col gap-1" data-testid="worklist-item">
                  <span className="font-title text-title-md">{it.patientName}{it.studyDate ? ` • ${it.studyDate}` : ''}</span>
                  <span className="font-label text-label-sm text-secondary-text">
                    {it.reviewed ? 'Đã ký kết quả' : 'Chưa ký'} • {it.analysis ? RUN_STATUS[it.analysis.status as ImagingRunStatus] ?? it.analysis.status : 'Không có yêu cầu gợi ý AI'}
                  </span>
                </Card></Link></li>
              ))}
            </ul>)}
        </>)}</QueryBoundary>
      </main>
    </>
  )
}
