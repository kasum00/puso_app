import { useParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { LinkButton } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { ErrorState, QueryBoundary } from '@/components/ui/States'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { originLabel } from './HealthRecords'

export default function RecordDetail() {
  const { recordId = '' } = useParams()
  const q = useSvc(['records', 'all', recordId], async () => { const [a, b, c] = await Promise.all([services.record.list('self'), services.record.list('father'), services.record.list('mother')]); return [...a, ...b, ...c] })
  return (
    <>
      <SubHeader title="Chi tiết hồ sơ" back="/records" right={<LinkButton to="/reports/share" variant="soft" icon="ios_share" className="px-3">Chia sẻ</LinkButton>} />
      <main className="px-page-margin flex flex-col gap-section">
        <QueryBoundary q={q}>{(all) => {
          const r = all.find((x) => x.id === recordId); if (!r) return <ErrorState message="Không tìm thấy hồ sơ." />
          return (<>
            <Card className="flex flex-col gap-1"><span className="self-start px-2 py-0.5 rounded-full bg-soft-mint font-label text-label-sm">{originLabel[r.origin]}</span><p className="font-label text-label-md text-secondary-text tabular-nums">{r.dateLabel}</p><h2 className="font-title text-title-lg">{r.title}</h2><p className="font-label text-label-md text-secondary-text">{r.provider}</p></Card>
            <Section title="Kết luận & Chỉ số chính"><p className="font-body text-body-md text-secondary-text text-pretty">{r.summary}</p>
              {r.id === 'rec-lab-1018' && null}</Section>
            {r.origin !== 'verified_record' && <p className="font-label text-label-sm text-secondary-text bg-missing-surface rounded-md p-3">Tài liệu này do người dùng cung cấp và chưa được cơ sở y tế xác minh.</p>}
          </>)
        }}</QueryBoundary>
      </main>
    </>
  )
}
