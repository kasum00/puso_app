import type { Pt } from './engine/pose'

/** Nạp MediaPipe Pose Landmarker từ chính gói ứng dụng (wasm + mô hình trong /mediapipe, /models): chạy được không cần mạng. */
type Landmarker = { detectForVideo: (v: HTMLVideoElement, ts: number) => { landmarks: Pt[][] }; close: () => void }
let cached: Promise<Landmarker> | null = null
export function loadPose(): Promise<Landmarker> {
  if (cached) return cached
  cached = (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
    const base = import.meta.env.BASE_URL ?? '/'
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe`)
    const opts = (delegate: 'GPU' | 'CPU') => ({ baseOptions: { modelAssetPath: `${base}models/pose_landmarker_lite.task`, delegate }, runningMode: 'VIDEO' as const, numPoses: 1 })
    try { return (await PoseLandmarker.createFromOptions(fileset, opts('GPU'))) as unknown as Landmarker } catch { return (await PoseLandmarker.createFromOptions(fileset, opts('CPU'))) as unknown as Landmarker }
  })()
  cached.catch(() => { cached = null })
  return cached
}
/** Các đoạn xương để vẽ khung người. */
export const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]]
export function drawPose(ctx: CanvasRenderingContext2D, lm: Pt[], w: number, h: number, color = '#22d3a6') {
  ctx.clearRect(0, 0, w, h); ctx.lineWidth = 5; ctx.strokeStyle = color; ctx.fillStyle = '#ffffff'
  for (const [a, b] of BONES) { const p = lm[a]; const q = lm[b]; if (!p || !q) continue; ctx.beginPath(); ctx.moveTo(p.x * w, p.y * h); ctx.lineTo(q.x * w, q.y * h); ctx.stroke() }
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const p = lm[i]; if (!p) continue; ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 6, 0, Math.PI * 2); ctx.fill() }
}
