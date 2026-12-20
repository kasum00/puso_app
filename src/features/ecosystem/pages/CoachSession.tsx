import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { Button, LinkButton } from '@/components/ui/Button'
import { EXERCISES } from '../data'
import { eco, type ExResult } from '@/services/http/companion'
import { errorText, LIVE } from '@/features/plus/live'
import { newCounter, step, STEADI_SOURCE } from '../engine/pose'
import type { Counter } from '../engine/pose'
import { loadPose, drawPose } from '../poseRuntime'
import { say } from '../voice'

type Phase = 'intro' | 'loading' | 'countdown' | 'running' | 'done'
const NUM = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười', 'mười một', 'mười hai', 'mười ba', 'mười bốn', 'mười lăm', 'mười sáu', 'mười bảy', 'mười tám', 'mười chín', 'hai mươi']

export default function CoachSession() {
  const { exId } = useParams(); const ex = EXERCISES.find((e) => e.id === exId) ?? EXERCISES[0]
  const [saved, setSaved] = useState<ExResult | null>(null); const [saveErr, setSaveErr] = useState('')
  const [phase, setPhase] = useState<Phase>('intro'); const [err, setErr] = useState(''); const [count, setCount] = useState(3)
  const [counter, setCounter] = useState<Counter>(newCounter(ex.kind)); const [left, setLeft] = useState(ex.seconds ?? 0); const [cue, setCue] = useState('')
  const [manual, setManual] = useState(false); const [usedArms, setUsedArms] = useState(false)
  const video = useRef<HTMLVideoElement>(null); const canvas = useRef<HTMLCanvasElement>(null); const stream = useRef<MediaStream | null>(null)
  const cRef = useRef<Counter>(counter); const running = useRef(false); const lastCue = useRef(0); const raf = useRef(0); const finished = useRef(false)

  const stopAll = () => { running.current = false; cancelAnimationFrame(raf.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => () => stopAll(), [])

  const finish = () => {
    if (finished.current) return
    finished.current = true; stopAll(); setPhase('done')
    const c = cRef.current
    const arms = usedArms || !c.armsOk
    say(`Xong. ${arms && ex.kind === 'chair_stand' ? 0 : c.reps} lần.`)
    if (!LIVE) { setSaveErr('Bản xem thử không có máy chủ nên kết quả không được lưu.'); return }
    // Máy chủ so bảng CDC STEADI theo tuổi/giới trong hồ sơ; chống tay = 0 điểm (BD-120).
    void eco.addExercise({ exerciseId: ex.id, reps: c.reps, usedArms: arms, manual, ...(c.peakL ? { peakLeftDeg: Math.round(c.peakL) } : {}), ...(c.peakR ? { peakRightDeg: Math.round(c.peakR) } : {}) })
      .then(setSaved).catch((e: unknown) => setSaveErr(errorText(e)))
  }

  const loop = (pose: Awaited<ReturnType<typeof loadPose>>) => {
    const v = video.current; const cv = canvas.current
    if (!running.current || !v || !cv) return
    if (v.readyState >= 2) {
      const res = pose.detectForVideo(v, performance.now()); const lm = res.landmarks?.[0]
      const ctx = cv.getContext('2d')
      if (lm && ctx) {
        cv.width = v.videoWidth; cv.height = v.videoHeight; drawPose(ctx, lm, cv.width, cv.height)
        const out = step(cRef.current, lm); cRef.current = out.c; setCounter(out.c)
        if (out.rep) say(NUM[out.rep] ?? String(out.rep))
        const now = performance.now()
        if (out.cue && now - lastCue.current > 4000) { lastCue.current = now; setCue(out.cue); if (!out.rep) say(out.cue) }
        if (ex.target && out.c.reps >= ex.target) { finish(); return }
      }
    }
    raf.current = requestAnimationFrame(() => loop(pose))
  }

  const begin = async () => {
    setErr(''); setPhase('loading')
    try {
      const [pose, st] = await Promise.all([loadPose(), navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false })])
      stream.current = st; if (video.current) { video.current.srcObject = st; await video.current.play() }
      countdown(() => { running.current = true; raf.current = requestAnimationFrame(() => loop(pose)) })
    } catch (e) { setErr(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? 'Chưa được phép dùng camera.' : 'Không mở được camera hoặc mô hình.'); setPhase('intro') }
  }
  const beginManual = () => { setManual(true); countdown(() => { running.current = true }) }
  const countdown = (go: () => void) => {
    finished.current = false; cRef.current = newCounter(ex.kind); setCounter(cRef.current); setLeft(ex.seconds ?? 0); setPhase('countdown'); let n = 3; setCount(n); say('Chuẩn bị. Ba')
    const t = setInterval(() => { n -= 1; setCount(n); if (n > 0) say(NUM[n]); else { clearInterval(t); say('Bắt đầu'); setPhase('running'); go() } }, 1000)
  }
  // Đồng hồ 30 giây của STEADI.
  useEffect(() => {
    if (phase !== 'running' || !ex.seconds) return
    const t = setInterval(() => setLeft((x) => { if (x <= 1) { clearInterval(t); setTimeout(finish, 0); return 0 } return x - 1 }), 1000)
    return () => clearInterval(t)
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps
  const manualRep = () => { const c = { ...cRef.current, reps: cRef.current.reps + 1 }; cRef.current = c; setCounter(c); say(NUM[c.reps] ?? String(c.reps)); if (ex.target && c.reps >= ex.target) finish() }

  const st = saved?.steadi ?? null
  return (
    <div className="min-h-screen bg-dark-ink text-white flex flex-col">
      <div className="px-4 pt-4 flex items-center justify-between gap-2">
        <Link to="/coach" onClick={stopAll} className="inline-flex items-center gap-1 min-h-[48px] px-3 rounded-full bg-white/10 font-label text-label-lg"><Icon name="arrow_back" />Thoát</Link>
        <span className="font-title text-title-md text-right">{ex.name}</span>
      </div>
      <main className="flex-1 px-4 py-4 flex flex-col gap-4">
        <div className={`relative rounded-2xl overflow-hidden bg-black aspect-[4/3] ${phase === 'intro' || manual ? 'hidden' : ''}`}>
          <video ref={video} playsInline muted className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
          <canvas ref={canvas} className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
          {phase === 'loading' && <div className="absolute inset-0 flex items-center justify-center font-title text-title-lg bg-black/60">Đang mở camera và mô hình…</div>}
          {phase === 'countdown' && <div className="absolute inset-0 flex items-center justify-center font-metric text-[6rem] bg-black/40">{count}</div>}
          {(phase === 'running' || phase === 'done') && <div className="absolute top-3 left-3 right-3 flex justify-between gap-2">
            <span className="bg-black/60 rounded-xl px-3 py-1 font-metric text-[2.5rem] tabular-nums">{counter.reps}{ex.target ? `/${ex.target}` : ''}</span>
            {ex.seconds ? <span className="bg-black/60 rounded-xl px-3 py-1 font-metric text-[2.5rem] tabular-nums">{left}s</span> : null}</div>}
          {cue && phase === 'running' && <div className="absolute bottom-3 left-3 right-3 bg-needs-attention text-dark-ink rounded-xl px-3 py-2 font-title text-title-md">{cue}</div>}
        </div>

        {phase === 'intro' && <section className="flex flex-col gap-3">
                    <ol className="flex flex-col gap-2 list-decimal pl-5 font-body text-body-lg">{ex.steps.map((x) => <li key={x}>{x}</li>)}</ol>
          <p className="bg-attention-surface text-on-attention-surface rounded-xl p-3 font-body text-body-md flex gap-2"><Icon name="warning" />{ex.safety}</p>
          {err && <p className="bg-urgent-surface text-on-urgent-surface rounded-xl p-3 font-body text-body-md">{err} Có thể dùng chế độ đếm tay.</p>}
          <Button onClick={() => void begin()} icon="videocam" full className="min-h-[64px] text-[1.25rem]">Bật camera và bắt đầu</Button>
          <Button variant="outline" onClick={beginManual} icon="touch_app" full className="bg-white/10 text-white border-white/30">Không có camera: người hỗ trợ đếm tay</Button>
        </section>}

        {manual && (phase === 'countdown' || phase === 'running') && <section className="flex flex-col items-center gap-4">
          <span className="font-metric text-[5rem] tabular-nums">{phase === 'countdown' ? count : counter.reps}</span>{ex.seconds ? <span className="font-metric text-[2rem] tabular-nums">{left}s</span> : null}
          <button type="button" onClick={manualRep} disabled={phase !== 'running'} className="w-full min-h-[120px] rounded-[28px] bg-stable text-white font-headline text-[2rem]">+1 lần</button>
          {ex.kind === 'chair_stand' && <label className="flex items-center gap-2 font-body text-body-lg"><input type="checkbox" checked={usedArms} onChange={(e) => setUsedArms(e.target.checked)} className="w-6 h-6" />Phải chống tay để đứng dậy</label>}
        </section>}

        {phase === 'running' && <div className="flex gap-2">
          
          <Button variant="outline" icon="pan_tool" onClick={finish} className="bg-white text-dark-ink">Tôi thấy mệt, dừng</Button></div>}

        {phase === 'done' && <section className="bg-white text-dark-ink rounded-2xl p-4 flex flex-col gap-3" aria-live="polite">
          <h1 className="font-headline text-headline-lg">{counter.reps} lần</h1>
          {st && st.cut !== null && <p className={`font-body text-body-lg ${st.below ? 'text-on-attention-surface' : ''}`}>{st.below ? `Dưới mức tham chiếu CDC STEADI cho tuổi và giới (${st.cut} lần): nên trao đổi với bác sĩ về nguy cơ té ngã.` : `Đạt mức tham chiếu CDC STEADI cho tuổi và giới (${st.cut} lần).`}</p>}
          {st && st.cut === null && <p className="font-body text-body-md">Chưa so được với bảng STEADI: hồ sơ thiếu tuổi hoặc giới, hoặc tuổi ngoài bảng (60–94).</p>}
          {ex.kind === 'chair_stand' && <p className="font-label text-label-sm text-secondary-text">Tham chiếu: {STEADI_SOURCE}. Kết quả do camera đếm, người hỗ trợ cần xác nhận trước khi gửi bác sĩ.</p>}
          {ex.kind === 'arm_raise' && <p className="font-body text-body-lg">Góc nâng tay tối đa: trái {Math.round(counter.peakL)}°, phải {Math.round(counter.peakR)}°{Math.abs(counter.peakL - counter.peakR) > 20 ? '. Hai bên chênh nhau rõ: ghi lại để chuyên viên phục hồi chức năng xem.' : '.'}</p>}
          <p className="font-label text-label-md text-secondary-text">{saved ? 'Đã lưu vào hồ sơ của bạn trên máy chủ.' : saveErr || 'Đang lưu…'}</p>
          <div className="grid grid-cols-2 gap-2"><LinkButton to="/council" icon="groups" variant="soft">Hội đồng AI</LinkButton><LinkButton to="/kitchen" icon="restaurant" variant="soft">Bữa sau ăn gì</LinkButton></div>
          <Button variant="outline" onClick={() => { setManual(false); setPhase('intro') }} icon="replay">Làm lại</Button>
        </section>}
      </main>
    </div>
  )
}
