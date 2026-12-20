import { describe, it, expect } from 'vitest'
import { bmr, dailyEnergy, targets, parseMealSentence, needsReferral, sum } from './nutrition'
import { stageAt, startAt, preDoseCheck, postDoseWatch, bpByAdherence, DEFAULT_CONFIG } from './careloop'
import { step, newCounter, steadiResult, angle } from './pose'
import type { Pt } from './pose'
import { runAgents, verify, coordinate } from './council'
import { DISHES, fatherCase } from './fixtures'

describe('dinh dưỡng', () => {
  it('Mifflin–St Jeor đúng công thức', () => {
    expect(bmr({ sex: 'male', age: 68, heightCm: 166, weightKg: 70, activeKcal: 0 })).toBe(Math.round(700 + 1037.5 - 340 + 5))
    expect(dailyEnergy({ sex: 'female', age: 36, heightCm: 160, weightKg: 52, activeKcal: 260 })).toBe(Math.round((520 + 1000 - 180 - 161) * 1.2 + 260))
  })
  it('AMDR và WHO', () => { const t = targets(2000); expect(t.protein).toEqual([50, 175]); expect(t.fat).toEqual([44, 78]); expect(t.sodiumMaxMg).toBe(2000); expect(t.sugarMaxG).toBe(50) })
  it('ghi bữa bằng một câu', () => {
    expect(parseMealSentence('Tối ăn hai bát cơm, thịt kho, canh chua và rau muống luộc', DISHES).items).toEqual([{ dishId: 'com-trang', qty: 2 }, { dishId: 'thit-kho', qty: 1 }, { dishId: 'canh-chua', qty: 1 }, { dishId: 'rau-luoc', qty: 1 }])
    expect(parseMealSentence('Sáng nay ăn một tô phở bò với cốc trà đá', DISHES).items.map((i) => i.dishId)).toEqual(['pho-bo', 'tra-da'])
    expect(parseMealSentence('hôm nay không nhớ', DISHES).items).toEqual([])
  })
  it('bệnh nền → chuyển chuyên gia', () => { expect(needsReferral(['Tăng huyết áp', 'Rối loạn mỡ máu'])).toEqual(['tăng huyết áp']); expect(needsReferral([])).toEqual([]) })
  it('cộng dồn', () => { expect(sum([{ dishId: 'com-trang', qty: 2 }], DISHES).kcal).toBe(390) })
})

describe('CareLoop', () => {
  const plan = { id: 'p', medId: 'm', at: 450, fixedTime: false }
  it('leo thang vòng tay → điện thoại → gia đình → bỏ lỡ', () => {
    const awake = { asleep: false }
    expect(stageAt(plan, {}, 440, awake).stage).toBe('upcoming')
    expect(stageAt(plan, {}, 450, awake).stage).toBe('band')
    expect(stageAt(plan, {}, 455, awake).stage).toBe('phone')
    expect(stageAt(plan, {}, 465, awake).stage).toBe('family')
    expect(stageAt(plan, {}, 510, awake).stage).toBe('missed')
    expect(stageAt(plan, { confirmedAt: 452, by: 'band_tap' }, 470, awake).stage).toBe('confirmed')
  })
  it('hoãn khi ngủ có giới hạn, thuốc giờ cố định không hoãn', () => {
    expect(startAt(plan, { asleep: true }, DEFAULT_CONFIG)).toEqual({ at: 480, deferred: 30 })
    expect(startAt(plan, { asleep: true, wakeAt: 460 }, DEFAULT_CONFIG)).toEqual({ at: 460, deferred: 10 })
    expect(startAt({ ...plan, fixedTime: true }, { asleep: true }, DEFAULT_CONFIG).deferred).toBe(0)
  })
  it('không có khoảng bác sĩ đặt thì không kiểm tra; không bao giờ khuyên bỏ liều', () => {
    expect(preDoseCheck('Huyết áp', 170, undefined)).toBeNull()
    const r = preDoseCheck('Huyết áp', 160, { sysMax: 150 }); expect(r?.level).toBe('notify'); expect(r?.text).toMatch(/không đổi liều/)
    expect(preDoseCheck('Mỡ máu', 160, { sysMax: 150 })).toBeNull()
  })
  it('theo dõi sau uống chỉ nêu sự kiện thật', () => {
    expect(postDoseWatch(450, [{ at: 470, kind: 'dizzy_report' }, { at: 600, kind: 'fall_suspect' }], undefined).flags).toHaveLength(1)
  })
  it('so sánh mô tả cần đủ dữ liệu', () => { expect(bpByAdherence([{ taken: true, nextMorningSys: 130 }, { taken: false, nextMorningSys: 150 }]).enough).toBe(false) })
})

describe('đếm động tác', () => {
  const body = (hipY: number, kneeY: number, ankleY: number, wrists: 'chest' | 'down' = 'chest'): Pt[] => {
    const lm: Pt[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
    lm[11] = { x: 0.45, y: 0.3 }; lm[12] = { x: 0.55, y: 0.3 }; lm[23] = { x: 0.46, y: hipY }; lm[24] = { x: 0.54, y: hipY }
    lm[25] = { x: 0.46, y: kneeY }; lm[26] = { x: 0.54, y: kneeY }; lm[27] = { x: 0.46, y: ankleY }; lm[28] = { x: 0.54, y: ankleY }
    lm[15] = wrists === 'chest' ? { x: 0.52, y: 0.34 } : { x: 0.4, y: 0.6 }; lm[16] = wrists === 'chest' ? { x: 0.48, y: 0.34 } : { x: 0.6, y: 0.6 }
    return lm
  }
  const stand = body(0.55, 0.75, 0.95); const sit = body(0.72, 0.76, 0.95)
  it('ngồi → đứng = 1 lần', () => {
    let c = newCounter('chair_stand'); let reps = 0
    for (const f of [sit, stand, sit, stand, sit, stand]) { const o = step(c, f); c = o.c; if (o.rep) reps = o.rep }
    expect(reps).toBe(3)
  })
  it('chống tay thì nhắc khoanh tay', () => { const o = step(newCounter('chair_stand'), body(0.72, 0.76, 0.95, 'down')); expect(o.cue).toMatch(/Khoanh/); expect(o.c.armsOk).toBe(false) })
  it('bảng STEADI', () => {
    expect(steadiResult(10, 68, 'male', false).below).toBe(true); expect(steadiResult(12, 68, 'male', false).below).toBe(false)
    expect(steadiResult(9, 72, 'female', false).cut).toBe(10); expect(steadiResult(15, 50, 'male', false).below).toBeUndefined()
    expect(steadiResult(14, 68, 'male', true).score).toBe(0)
  })
  it('góc', () => { expect(Math.round(angle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }))).toBe(90) })
})

describe('Hội đồng AI', () => {
  it('kiểm chứng loại câu không dẫn chứng, điều phối chọn một hành động an toàn trước', () => {
    const d = fatherCase({ score: 9, below: true }); const fs = runAgents(d); const { kept, dropped } = verify(fs, d)
    expect(dropped.map((x) => x.f.id)).toContain('d1'); expect(kept.every((k) => k.evidence.length > 0)).toBe(true)
    expect(coordinate(kept).action.kind).toBe('safety')
  })
  it('dẫn chứng giả bị loại', () => {
    const d = fatherCase(); const { dropped } = verify([{ id: 'x', agent: 'vitals', claim: 'a', evidence: [{ ref: 'bp-999', label: '?' }], severity: 'info' }], d)
    expect(dropped[0].reason).toMatch(/bp-999/)
  })
})
