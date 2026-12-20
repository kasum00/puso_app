/**
 * PUSO CareLoop: nhắc thuốc khép kín (người cao tuổi – người chăm sóc – con ở xa – bác sĩ).
 * Nguyên tắc an toàn (không đổi được bằng cấu hình):
 *  1. PUSO KHÔNG BAO GIỜ tự bỏ, đổi, tăng hay giảm liều. Sinh hiệu bất thường trước cữ thuốc chỉ dẫn tới "báo người nhà / hỏi bác sĩ".
 *  2. Không có ngưỡng y khoa mặc định. Khoảng huyết áp dùng để kiểm tra trước/sau cữ thuốc do bác sĩ điều trị nhập; để trống = không kiểm tra.
 *  3. Hoãn nhắc khi đang ngủ chỉ áp dụng cho thuốc KHÔNG có giờ cố định và tối đa `maxDeferMin` do gia đình đặt.
 * Mốc leo thang (vòng tay → điện thoại giọng người thân → con + người chăm sóc) là lựa chọn sản phẩm, gia đình chỉnh được.
 */
export type Stage = 'upcoming' | 'deferred' | 'band' | 'phone' | 'family' | 'confirmed' | 'missed'
export type ConfirmBy = 'band_tap' | 'phone_button' | 'voice' | 'caregiver' | 'family'
export interface LoopConfig { phoneAfterMin: number; familyAfterMin: number; missAfterMin: number; maxDeferMin: number; postWatchMin: number }
export const DEFAULT_CONFIG: LoopConfig = { phoneAfterMin: 5, familyAfterMin: 15, missAfterMin: 60, maxDeferMin: 30, postWatchMin: 60 }
export interface DosePlan { id: string; medId: string; at: number /* phút trong ngày */; fixedTime: boolean }
export interface DoseRecord { confirmedAt?: number; by?: ConfirmBy }
export interface BandState { asleep: boolean; wakeAt?: number /* phút trong ngày dự kiến thức (từ vòng tay) */ }
export interface DoctorRange { sysMin?: number; sysMax?: number; setBy?: string }

export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`
export const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }

/** Giờ bắt đầu nhắc thực tế sau khi tính hoãn vì đang ngủ. */
export function startAt(p: DosePlan, band: BandState, cfg: LoopConfig) {
  if (p.fixedTime || !band.asleep) return { at: p.at, deferred: 0 }
  const wake = band.wakeAt ?? p.at + cfg.maxDeferMin
  const at = Math.min(Math.max(p.at, wake), p.at + cfg.maxDeferMin)
  return { at, deferred: at - p.at }
}

export interface StageInfo { stage: Stage; since: number; next?: { stage: Stage; at: number }; deferredMin: number }
export function stageAt(p: DosePlan, r: DoseRecord, now: number, band: BandState, cfg: LoopConfig = DEFAULT_CONFIG): StageInfo {
  const { at, deferred } = startAt(p, band, cfg)
  if (r.confirmedAt !== undefined && r.confirmedAt <= now) return { stage: 'confirmed', since: r.confirmedAt, deferredMin: deferred }
  const ladder: { stage: Stage; at: number }[] = [
    { stage: 'band', at }, { stage: 'phone', at: at + cfg.phoneAfterMin }, { stage: 'family', at: at + cfg.familyAfterMin }, { stage: 'missed', at: at + cfg.missAfterMin },
  ]
  if (now < p.at) return { stage: 'upcoming', since: now, next: ladder[0], deferredMin: deferred }
  if (now < at) return { stage: 'deferred', since: p.at, next: ladder[0], deferredMin: deferred }
  let cur = ladder[0]; let nxt: { stage: Stage; at: number } | undefined = ladder[1]
  for (let i = 0; i < ladder.length; i++) if (now >= ladder[i].at) { cur = ladder[i]; nxt = ladder[i + 1] }
  return { stage: cur.stage, since: cur.at, next: nxt, deferredMin: deferred }
}

/** Hành động hệ thống tại mỗi bậc (để hiển thị và để backend xếp job). */
export const STAGE_ACTIONS: Record<Stage, string> = {
  upcoming: 'Chưa tới giờ',
  deferred: 'Đang ngủ: hoãn nhắc, chưa quá giới hạn gia đình đặt',
  band: 'Vòng tay rung nhẹ và sáng đèn theo cữ',
  phone: 'Điện thoại đổ chuông, phát giọng người thân',
  family: 'Báo con ở xa và người chăm sóc, gợi ý gọi điện',
  confirmed: 'Đã uống, con cháu nhận tin',
  missed: 'Ghi nhận bỏ lỡ, không nhắc uống bù trừ khi bác sĩ dặn',
}
export const SLOT_COLOR = (at: number) => (at < 11 * 60 ? { name: 'Sáng', led: '#2F6FEB' } : at < 17 * 60 ? { name: 'Trưa', led: '#F08A24' } : { name: 'Tối', led: '#7B4FD6' })

/** Kiểm tra trước cữ: chỉ dùng khoảng do bác sĩ nhập. Không bao giờ trả về "bỏ liều". */
export function preDoseCheck(purpose: string, lastSys: number | undefined, range: DoctorRange | undefined) {
  if (!/huyết áp/i.test(purpose) || !range || (range.sysMin === undefined && range.sysMax === undefined)) return null
  if (lastSys === undefined) return { level: 'info' as const, text: 'Chưa có số đo huyết áp gần đây. Người chăm sóc có thể đo trước khi uống theo dặn dò của bác sĩ.' }
  const low = range.sysMin !== undefined && lastSys < range.sysMin; const high = range.sysMax !== undefined && lastSys > range.sysMax
  if (!low && !high) return null
  return { level: 'notify' as const, text: `Huyết áp tâm thu đo gần nhất ${lastSys} mmHg nằm ngoài khoảng bác sĩ đã đặt (${range.sysMin ?? '–'}–${range.sysMax ?? '–'}). PUSO không đổi liều: đã báo người nhà và người chăm sóc đo lại, hỏi ý kiến bác sĩ.` }
}

export interface PostEvent { at: number; kind: 'fall_suspect' | 'dizzy_report' | 'bp_reading'; sys?: number }
/** Theo dõi sau uống trong `postWatchMin`: chỉ nêu sự kiện thật (té ngã nghi ngờ từ chuỗi IMU, tự báo choáng, số đo ngoài khoảng bác sĩ). */
export function postDoseWatch(confirmedAt: number, events: PostEvent[], range: DoctorRange | undefined, cfg: LoopConfig = DEFAULT_CONFIG) {
  const inWin = events.filter((e) => e.at >= confirmedAt && e.at <= confirmedAt + cfg.postWatchMin)
  const flags = inWin.flatMap((e) => {
    if (e.kind === 'fall_suspect') return [`${hhmm(e.at)}: vòng tay ghi nhận nghi té ngã`]
    if (e.kind === 'dizzy_report') return [`${hhmm(e.at)}: người dùng báo chóng mặt`]
    if (e.kind === 'bp_reading' && e.sys !== undefined && range && ((range.sysMin !== undefined && e.sys < range.sysMin) || (range.sysMax !== undefined && e.sys > range.sysMax))) return [`${hhmm(e.at)}: huyết áp ${e.sys} mmHg ngoài khoảng bác sĩ đặt`]
    return []
  })
  return { windowEnd: confirmedAt + cfg.postWatchMin, flags, ok: flags.length === 0 }
}

/** Tuân thủ theo từng thuốc. */
export function adherence(days: { medId: string; taken: boolean }[]) {
  const by: Record<string, { taken: number; total: number }> = {}
  for (const d of days) { by[d.medId] ??= { taken: 0, total: 0 }; by[d.medId].total++; if (d.taken) by[d.medId].taken++ }
  return by
}

/** So sánh mô tả (không phải nhân quả): trung bình HA sáng ngày sau cữ uống đủ vs ngày sau cữ bỏ lỡ. */
export function bpByAdherence(rows: { taken: boolean; nextMorningSys?: number }[]) {
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : undefined)
  const t = rows.filter((r) => r.taken && r.nextMorningSys !== undefined).map((r) => r.nextMorningSys as number)
  const m = rows.filter((r) => !r.taken && r.nextMorningSys !== undefined).map((r) => r.nextMorningSys as number)
  return { takenAvg: avg(t), missedAvg: avg(m), nTaken: t.length, nMissed: m.length, enough: t.length >= 3 && m.length >= 3 }
}
