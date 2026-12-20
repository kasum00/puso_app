import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { companion, type LatestItem } from '@/services/http/companion'
import { BAND_SENSORS } from '../data'
import { Note, Tile } from '../components/Bits'
import { FormError, Live, useAct, useLive, when } from '../live'

const LABEL: Record<string, { name: string; unit: string }> = { heart_rate: { name: 'Nhịp tim', unit: 'lần/phút' }, spo2: { name: 'SpO₂', unit: '%' }, temperature: { name: 'Nhiệt độ', unit: '°C' }, steps: { name: 'Bước chân', unit: 'bước' } }

/** Vòng tay PUSO: ghép vòng, số đo mới nhất vòng gửi lên, ECG chờ bác sĩ đọc, té ngã. Không có số nào ngoài dữ liệu máy chủ. */
export default function BandCenter() {
  const devices = useLive(['devices'], companion.devices)
  const latest = useLive(['latest'], () => companion.latest())
  const ecgs = useLive(['ecgs'], () => companion.ecgs())
  const [serial, setSerial] = useState('')
  const pair = useAct((s: string) => companion.pair(s.trim()), [['devices']])
  const unpair = useAct((id: string) => companion.unpair(id), [['devices']])
  const fromBand = (x: LatestItem) => x.source === 'device' || x.source === 'watch'
  return (
    <>
      <SubHeader title="Vòng tay PUSO" subtitle="Ghép vòng, số đo, điện tâm đồ, té ngã" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={devices} isEmpty={(d) => d.length === 0} empty={
          <span className="flex flex-col gap-3 w-full">
            <span>Chưa ghép vòng tay nào. Bật Bluetooth, chạm vòng vào điện thoại rồi nhập số sê-ri in mặt sau vòng.</span>
            <Input label="Số sê-ri vòng" value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="VD: PB0-…" />
            <FormError text={pair.error} />
            <Button icon="link" disabled={pair.busy || serial.trim().length < 4} onClick={() => void pair.run(serial)}>Ghép vòng</Button>
          </span>}>
          {(d) => d.map((x) => (
            <section key={x.id} className="rounded-2xl bg-dark-ink text-white p-4 flex items-center gap-4">
              <Icon name="watch" className="text-[2rem]" />
              <div className="flex-1 min-w-0">
                <p className="font-title text-title-md">{x.name ?? 'Vòng tay PUSO'} <span className="font-label text-label-sm text-white/70">{x.serialMasked}</span></p>
                <p className="font-label text-label-md text-white/80">{x.status.lastSyncAt ? `Lần cuối gửi dữ liệu: ${when(x.status.lastSyncAt)}` : 'Vòng chưa gửi dữ liệu nào lên máy chủ'}</p>
              </div>
              <Button variant="ghost" className="text-white" onClick={() => void unpair.run(x.id)} disabled={unpair.busy}>Gỡ</Button>
            </section>))}
        </Live>

        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Số đo mới nhất từ vòng</h2>
          <Live q={latest} isEmpty={(d) => !d.some(fromBand)} empty="Chưa có số đo nào từ vòng tay.">
            {(d) => <ul className="grid grid-cols-2 gap-2">{d.filter((x) => fromBand(x) && LABEL[x.metric]).map((x) => (
              <li key={x.metric} className="bg-card-surface border border-border-subtle rounded-xl p-3">
                <p className="font-label text-label-md text-secondary-text">{LABEL[x.metric]?.name}</p>
                <p className="font-metric text-title-lg tabular-nums">{x.value} <span className="font-label text-label-sm">{LABEL[x.metric]?.unit}</span></p>
                <p className="font-label text-label-sm text-secondary-text">{when(x.measuredAt)}{x.stale ? ' • cũ' : ''}</p>
              </li>))}</ul>}
          </Live>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-title text-title-lg">Điện tâm đồ (ECG) 1 chuyển đạo</h2>
          <Live q={ecgs} isEmpty={(d) => d.length === 0} empty="Chưa có bản ECG nào. Khi vòng thấy nhịp không đều, PUSO mời đo 30 giây trên vòng; bản ghi gửi bác sĩ đọc.">
            {(d) => <p className="font-body text-body-md">Bản gần nhất {when(d[0]?.recordedAt)}: {d[0]?.review ? 'bác sĩ đã đọc' : 'đang chờ bác sĩ đọc'}.</p>}
          </Live>
          <Link to="/band/ecg" className="font-label text-label-lg text-primary-dark underline min-h-[48px] inline-flex items-center">Xem các bản ECG</Link>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-title text-title-lg">Té ngã và nguy cơ té ngã</h2>
          <Tile to="/band/fall" icon="elderly" title="Khi bị té" body="Vòng rung đếm ngược 30 giây; không ai giữ nút xanh thì báo người thân" />
          <Tile to="/coach/steadi-30s" icon="chair" title="Kiểm tra STEADI 30 giây" body="Camera đếm số lần đứng lên ngồi xuống, máy chủ so bảng CDC theo tuổi" />
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-title text-title-lg">Vòng đo những gì</h2>
          <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{BAND_SENSORS.map((s) => (
            <li key={s.id} className="p-3 flex gap-3"><Icon name={s.icon} className="text-primary-deep-teal" /><p className="font-body text-body-md">{s.reads}</p></li>))}</ul>
          <Note>Vòng không có micro: SOS bằng giọng nói chạy trên điện thoại.</Note>
        </section>
      </main>
    </>
  )
}
