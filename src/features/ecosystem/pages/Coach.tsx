import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { eco } from '@/services/http/companion'
import { Live, LIVE, useLive, when } from '@/features/plus/live'
import { EXERCISES } from '../data'

export default function Coach() {
  const res = useLive(['exercises', 'self'], () => eco.exercises('me'))
  return (
    <>
      <SubHeader title="Tập cùng PUSO" subtitle="Camera đếm động tác, nhắc lỗi bằng giọng Việt" back="/eco" />
      <main className="px-page-margin flex flex-col gap-section">
        <section className="bg-dark-ink text-white rounded-xl p-4 flex flex-col gap-2">
          <p className="font-title text-title-lg">Video không rời khỏi máy</p>
          <p className="font-body text-body-md text-white/80">PUSO nhận 33 điểm khớp ngay trên điện thoại hoặc máy tính. Chỉ số lần, góc khớp và kết quả được lưu, không lưu hình ảnh.</p>
        </section>
        <ul className="flex flex-col gap-3">{EXERCISES.map((e) => (
          <li key={e.id}><Link to={`/coach/${e.id}`} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3 items-center min-h-[72px]">
            <span className="w-12 h-12 rounded-full bg-soft-mint text-primary-deep-teal flex items-center justify-center"><Icon name={e.kind === 'arm_raise' ? 'accessibility_new' : e.kind === 'squat' ? 'sports_gymnastics' : 'chair'} /></span>
            <span className="flex-1 min-w-0"><span className="block font-title text-title-md">{e.name}</span><span className="block font-label text-label-md text-secondary-text">{e.who}</span><span className="block font-label text-label-sm text-secondary-text">Nguồn: {e.source}</span></span>
            <Icon name="chevron_right" /></Link></li>))}</ul>
        {LIVE && <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Kết quả đã lưu</h2>
          <Live q={res} isEmpty={(d) => d.items.length === 0} empty="Chưa có buổi tập nào được lưu.">
            {(d) => <ul className="flex flex-col gap-2">{d.items.slice(0, 10).map((c) => <li key={c.id} className="bg-card-surface border border-border-subtle rounded-xl p-3 font-body text-body-md">
              {when(c.performedAt)} • {EXERCISES.find((e) => e.id === c.exerciseId)?.name ?? c.exerciseId}: <b>{c.reps} lần</b>{c.steadi?.below ? ` (dưới mức tham chiếu STEADI ${c.steadi.cut})` : ''}{c.peakLeftDeg !== null && c.exerciseId === 'arm-raise' ? ` • tay trái ${Math.round(c.peakLeftDeg)}°, tay phải ${Math.round(c.peakRightDeg ?? 0)}°` : ''}{c.usedArms ? ' • có chống tay' : ''}{c.manual ? ' • đếm tay' : ''}</li>)}</ul>}
          </Live></section>}
      </main>
    </>
  )
}
