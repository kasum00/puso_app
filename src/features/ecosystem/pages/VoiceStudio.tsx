import { useRef, useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { useUi } from '@/stores/ui'
import { services } from '@/services'
import { Live, useLive } from '@/features/plus/live'
import { defaultScript, medKey, saveClip, useVoice } from '../store'
import { PillArt } from '../components/PillArt'
import { playReminder } from '../voice'

/** Ghi âm lời nhắc cho từng thuốc trong lịch thuốc thật (từ máy chủ) và chụp ảnh vỉ thuốc. Không nhân bản giọng nói bằng AI. */
export default function VoiceStudio() {
  const meds = useLive(['meds', 'self'], () => services.medication.list('self'))
  const v = useVoice(); const toast = useUi((u) => u.showToast)
  const [recording, setRecording] = useState<string | null>(null); const [by, setBy] = useState('')
  const mr = useRef<MediaRecorder | null>(null)
  const canRecord = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  const meta = (k: string, name: string) => v.voices[k] ?? { by: '', script: defaultScript(name), recorded: false }
  const mark = (k: string, name: string) => v.setVoice(k, { ...meta(k, name), by: by.trim() || 'người thân', recorded: true })
  const start = async (k: string, name: string) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); const chunks: Blob[] = []
      const r = new MediaRecorder(stream); r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = async () => { stream.getTracks().forEach((t) => t.stop()); await saveClip(k, new Blob(chunks, { type: r.mimeType })); mark(k, name); toast('Đã lưu lời nhắc trên máy này', 'success') }
      r.start(); mr.current = r; setRecording(k)
    } catch { toast('Không mở được micro. Có thể tải lên tệp ghi âm thay thế.', 'error') }
  }
  const stop = () => { mr.current?.stop(); setRecording(null) }
  const upload = async (k: string, name: string, f?: File) => { if (!f) return; await saveClip(k, f); mark(k, name); toast('Đã lưu tệp ghi âm', 'success') }
  const photo = (k: string, f?: File) => { if (!f) return; const r = new FileReader(); r.onload = () => v.setPillPhoto(k, String(r.result)); r.readAsDataURL(f) }
  return (
    <>
      <SubHeader title="Giọng người thân" subtitle="Lời nhắc bằng chính giọng con cháu" back="/careloop" />
      <main className="px-page-margin flex flex-col gap-section">
        <label className="flex flex-col gap-1 font-label text-label-md">Người ghi âm<input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Ví dụ: con gái" className="min-h-[48px] rounded-lg border border-border-subtle px-3 text-[16px]" /></label>
        <Live q={meds} isEmpty={(d) => d.filter((m) => m.active).length === 0} empty="Chưa có thuốc nào trong lịch. Thêm thuốc ở mục Thuốc trước.">
          {(d) => <>{d.filter((m) => m.active).map((m) => { const k = medKey(m.name); const x = meta(k, m.name); return (
            <section key={m.id} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3"><div className="w-28"><PillArt name={m.name} dose={m.dose} shape="round" tint="#F3F6FF" photo={v.pillPhoto[k]} /></div>
                <div className="flex-1"><h2 className="font-title text-title-md">{m.name} {m.dose}</h2><p className="font-label text-label-md text-secondary-text">{m.slot}{m.mealNote ? ` • ${m.mealNote}` : ''}</p>
                  <p className="font-label text-label-md text-secondary-text">{x.recorded ? `Đã có giọng ${x.by}` : 'Chưa ghi âm: đang dùng giọng đọc máy'}</p></div></div>
              <label className="flex flex-col gap-1 font-label text-label-md">Lời nhắc<textarea rows={2} value={x.script} onChange={(e) => v.setVoice(k, { ...x, script: e.target.value })} className="rounded-lg border border-border-subtle p-3 text-[16px]" /></label>
              <div className="flex flex-wrap gap-2">
                {canRecord && (recording === k ? <Button variant="primary" icon="stop_circle" onClick={stop}>Dừng và lưu</Button> : <Button variant="soft" icon="mic" onClick={() => void start(k, m.name)} disabled={!!recording}>Ghi âm</Button>)}
                <label className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-border-subtle font-label text-label-lg cursor-pointer"><Icon name="upload_file" />Tải tệp ghi âm<input type="file" accept="audio/*" className="sr-only" onChange={(e) => void upload(k, m.name, e.target.files?.[0])} /></label>
                <Button variant="outline" icon="volume_up" onClick={() => void playReminder(k, x.script)}>Nghe thử</Button>
                <label className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-border-subtle font-label text-label-lg cursor-pointer"><Icon name="photo_camera" />Chụp vỉ thuốc thật<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => photo(k, e.target.files?.[0])} /></label>
              </div>
            </section>) })}</>}
        </Live>
        <section className="bg-ai-surface border border-ai-border rounded-xl p-4 flex gap-3"><Icon name="verified_user" className="text-primary-deep-teal" />
          <p className="font-body text-body-md">Giọng nói là dữ liệu cá nhân. PUSO chỉ phát lại bản ghi âm thật của người thân, không dùng AI nhân bản giọng nói. Bản ghi và ảnh vỉ thuốc lưu trên chính máy này, xóa được bất cứ lúc nào bằng cách xóa dữ liệu ứng dụng.</p></section>
      </main>
    </>
  )
}
