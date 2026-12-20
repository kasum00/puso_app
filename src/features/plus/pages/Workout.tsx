import { useEffect, useRef, useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input, SegmentedControl } from '@/components/ui/Controls'
import { companion, type Workout as W } from '@/services/http/companion'
import { Note } from '../components/Bits'
import { FormError, LIVE, Live, NoServer, useAct, useLive, when } from '../live'

const ACT: Record<W['activity'], string> = { walk: 'Đi bộ', run: 'Chạy bộ', cycle: 'Đạp xe' }
const REASON: Record<string, string> = { manual: 'tự ghi, không có GPS', speed_out_of_band: 'tốc độ không hợp với môn này', step_too_fast: 'có đoạn di chuyển quá nhanh (đi xe?)', too_few_points: 'GPS quá ít điểm', points_outside_session: 'điểm GPS ngoài giờ tập' }

/** Buổi tập: GPS thật của điện thoại; máy chủ tính quãng đường từ đường đi và chỉ cộng xu khi hợp lệ. Không có nhịp tim/tốc độ giả. */
export default function Workout() {
  const list = useLive(['workouts'], () => companion.workouts())
  const [act, setAct] = useState<W['activity']>('walk')
  const [track, setTrack] = useState<{ t: string; lat: number; lng: number }[]>([]); const [since, setSince] = useState<string | null>(null)
  const [mins, setMins] = useState(''); const [last, setLast] = useState<W | null>(null); const [gpsErr, setGpsErr] = useState<string | null>(null)
  const watch = useRef<number | null>(null)
  const save = useAct((b: Parameters<typeof companion.addWorkout>[0]) => companion.addWorkout(b), [['workouts'], ['wallet']])
  useEffect(() => () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current) }, [])
  const start = () => {
    if (!('geolocation' in navigator)) { setGpsErr('Thiết bị này không có GPS.'); return }
    setTrack([]); setGpsErr(null); setSince(new Date().toISOString())
    watch.current = navigator.geolocation.watchPosition((p) => setTrack((t) => [...t, { t: new Date(p.timestamp).toISOString(), lat: p.coords.latitude, lng: p.coords.longitude }]), () => setGpsErr('Không lấy được vị trí (chưa cho phép GPS?).'), { enableHighAccuracy: true, maximumAge: 0 })
  }
  const stop = async () => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); watch.current = null
    if (!since) return
    const r = await save.run({ activity: act, startedAt: since, endedAt: new Date().toISOString(), source: 'gps', track }).catch(() => null)
    setSince(null); if (r) setLast(r)
  }
  const manual = async () => {
    const n = Math.round(Number(mins)); if (!(n >= 1 && n <= 360)) return
    const end = new Date(); const r = await save.run({ activity: act, startedAt: new Date(end.getTime() - n * 60_000).toISOString(), endedAt: end.toISOString(), source: 'manual' }).catch(() => null)
    if (r) { setLast(r); setMins('') }
  }
  return (
    <>
      <SubHeader title="Ghi buổi tập" subtitle="GPS thật, máy chủ kiểm tra" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <>
          <SegmentedControl label="Môn" value={act} onChange={setAct} options={(Object.keys(ACT) as W['activity'][]).map((id) => ({ id, label: ACT[id] }))} />
          {since ? (
            <section className="rounded-2xl bg-dark-ink text-white p-4 flex flex-col gap-2">
              <p className="font-title text-title-md">Đang ghi {ACT[act].toLowerCase()} từ {when(since)}</p>
              <p className="font-label text-label-md text-white/80">Đã nhận {track.length} điểm GPS</p>
              <Button onClick={() => void stop()} disabled={save.busy}>Kết thúc và lưu</Button>
            </section>
          ) : <Button icon="play_arrow" onClick={start}>Bắt đầu với GPS</Button>}
          <FormError text={gpsErr ?? save.error} />
          <section className="flex items-end gap-2">
            <Input label="Hoặc tự ghi số phút (không cộng xu)" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value)} />
            <Button variant="outline" disabled={save.busy || !mins} onClick={() => void manual()}>Lưu</Button>
          </section>
          {last && <p className="font-body text-body-md bg-soft-mint rounded-xl p-3">Đã lưu {ACT[last.activity].toLowerCase()} {last.minutes} phút{last.distanceM !== null ? `, ${(last.distanceM / 1000).toFixed(2)} km` : ''}. {last.verified ? `Hợp lệ: +${last.awardedXu} xu.` : `Không cộng xu: ${REASON[last.check?.reason ?? 'manual'] ?? last.check?.reason}.`}</p>}
        </>}
        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Các buổi đã lưu</h2>
          <Live q={list} isEmpty={(d) => d.items.length === 0} empty="Chưa có buổi tập nào.">
            {(d) => <>
              <p className="font-body text-body-md">7 ngày qua: {d.last7Days.sessions} buổi, {d.last7Days.minutes} phút{d.last7Days.distanceM ? `, ${(d.last7Days.distanceM / 1000).toFixed(1)} km` : ''}.</p>
              <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{d.items.map((w) => (
                <li key={w.id} className="p-3"><p className="font-title text-title-md">{ACT[w.activity]} • {w.minutes} phút{w.distanceM !== null ? ` • ${(w.distanceM / 1000).toFixed(2)} km` : ''}</p>
                  <p className="font-label text-label-md text-secondary-text">{when(w.startedAt)} • {w.source === 'gps' ? (w.verified ? `GPS hợp lệ, +${w.awardedXu} xu` : 'GPS chưa hợp lệ') : 'tự ghi'}</p></li>))}</ul>
            </>}
          </Live>
        </section>
        <Note>Xu chỉ cộng khi tốc độ trung bình hợp với môn tập (luật chống gian lận của PUSO, không phải lời khuyên y khoa), có mức trần mỗi ngày do máy chủ đặt.</Note>
      </main>
    </>
  )
}
