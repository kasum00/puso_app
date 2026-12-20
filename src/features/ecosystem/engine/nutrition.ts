/**
 * Bếp PUSO: mọi con số dinh dưỡng được TÍNH bằng công thức công bố, không để AI tự đoán (bài học "ảo giác số liệu" của các trợ lý dinh dưỡng).
 * - Năng lượng nghỉ (BMR): Mifflin–St Jeor (1990).
 * - Năng lượng ngày = BMR × 1,2 (mức tĩnh tại) + năng lượng vận động đo bởi vòng tay PUSO. Không dùng hệ số "mức vận động" tự khai.
 * - Tỷ lệ đa lượng: AMDR (Institute of Medicine, 2005): bột đường 45–65%, đạm 10–35%, béo 20–35% năng lượng.
 * - Giới hạn chung: WHO — natri < 2.000 mg/ngày (≈ 5 g muối), đường tự do < 10% năng lượng.
 * Người có bệnh nền (tăng huyết áp, đái tháo đường, gout, bệnh thận, rối loạn ăn uống, mang thai): KHÔNG tự kê thực đơn điều trị,
 * chỉ hiển thị giới hạn chung của WHO và chuyển tới bác sĩ / chuyên gia dinh dưỡng (NUTRITION_REFERRAL).
 */
export type Sex = 'male' | 'female'
export interface BodyInput { sex: Sex; age: number; heightCm: number; weightKg: number; activeKcal: number }
export interface Dish { id: string; name: string; aliases: string[]; portion: string; grams: number; kcal: number; protein: number; carb: number; fat: number; sodiumMg: number; sugarG: number; tags: string[] }
export interface MealItem { dishId: string; qty: number }
export interface Totals { kcal: number; protein: number; carb: number; fat: number; sodiumMg: number; sugarG: number }

export const bmr = ({ sex, age, heightCm, weightKg }: BodyInput) => Math.round(10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161))
export const dailyEnergy = (b: BodyInput) => Math.round(bmr(b) * 1.2 + Math.max(0, b.activeKcal))

export const AMDR = { carb: [0.45, 0.65], protein: [0.1, 0.35], fat: [0.2, 0.35] } as const
export const WHO_LIMITS = { sodiumMg: 2000, freeSugarShare: 0.1 } as const
export const SOURCES = {
  bmr: 'Mifflin MD, St Jeor ST et al. Am J Clin Nutr 1990;51:241–247',
  amdr: 'Institute of Medicine. Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids (2005)',
  sodium: 'WHO. Guideline: Sodium intake for adults and children (2012)',
  sugar: 'WHO. Guideline: Sugars intake for adults and children (2015)',
} as const

/** Khoảng mục tiêu theo gram (đạm, bột đường 4 kcal/g; béo 9 kcal/g). */
export function targets(energy: number) {
  const g = (share: readonly [number, number], kcalPerG: number) => [Math.round((energy * share[0]) / kcalPerG), Math.round((energy * share[1]) / kcalPerG)] as [number, number]
  return { energy, carb: g(AMDR.carb, 4), protein: g(AMDR.protein, 4), fat: g(AMDR.fat, 9), sodiumMaxMg: WHO_LIMITS.sodiumMg, sugarMaxG: Math.round((energy * WHO_LIMITS.freeSugarShare) / 4) }
}

export function sum(items: MealItem[], db: Dish[]): Totals {
  const t: Totals = { kcal: 0, protein: 0, carb: 0, fat: 0, sodiumMg: 0, sugarG: 0 }
  for (const it of items) {
    const d = db.find((x) => x.id === it.dishId); if (!d) continue
    t.kcal += d.kcal * it.qty; t.protein += d.protein * it.qty; t.carb += d.carb * it.qty; t.fat += d.fat * it.qty; t.sodiumMg += d.sodiumMg * it.qty; t.sugarG += d.sugarG * it.qty
  }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), carb: Math.round(t.carb), fat: Math.round(t.fat), sodiumMg: Math.round(t.sodiumMg), sugarG: Math.round(t.sugarG) }
}

/** Bệnh nền cần chuyên gia: PUSO không kê thực đơn điều trị cho các nhóm này. */
const REFERRAL = ['tăng huyết áp', 'đái tháo đường', 'tiểu đường', 'gout', 'gút', 'bệnh thận', 'suy thận', 'rối loạn ăn uống', 'mang thai', 'suy tim', 'xơ gan']
export function needsReferral(conditions: string[]) {
  const low = conditions.map((c) => c.toLowerCase())
  return REFERRAL.filter((r) => low.some((c) => c.includes(r)))
}

/* ───────── Ghi bữa ăn bằng 1 câu nói / gõ ("trưa nay ăn một bát phở bò với cốc trà đá") ───────── */
const NUM: Record<string, number> = { 'nửa': 0.5, 'một': 1, 'mot': 1, '1': 1, 'hai': 2, '2': 2, 'ba': 3, '3': 3, 'bốn': 4, '4': 4, 'năm': 5, '5': 5 }
const strip = (s: string) => s.toLowerCase().normalize('NFC').replace(/[.,;!?]/g, ' ').replace(/\s+/g, ' ').trim()
export function parseMealSentence(text: string, db: Dish[]): { items: MealItem[]; unknown: string[] } {
  const s = ` ${strip(text)} `
  const found: { dish: Dish; at: number; len: number }[] = []
  for (const d of db) for (const a of [d.name, ...d.aliases]) {
    const key = ` ${strip(a)} `; const at = s.indexOf(key)
    if (at >= 0) found.push({ dish: d, at, len: key.length })
  }
  // Ưu tiên cụm dài nhất ("phở bò" thắng "phở"), bỏ các cụm chồng lấn.
  found.sort((a, b) => b.len - a.len)
  const taken: [number, number][] = []; const picked: typeof found = []
  for (const f of found) { const a0 = f.at + 1; const end = f.at + f.len - 1; if (taken.some(([a, b]) => a0 < b && end > a)) continue; taken.push([a0, end]); picked.push(f) }
  picked.sort((a, b) => a.at - b.at)
  const items: MealItem[] = picked.map((p, i) => {
    // Chỉ xét tối đa 3 từ đứng ngay trước món, sau món trước đó ("hai bát cơm, thịt kho" → thịt kho = 1).
    const prevEnd = i > 0 ? picked[i - 1].at + picked[i - 1].len - 1 : 0
    const before = s.slice(prevEnd, p.at + 1).trim().split(' ').filter(Boolean).slice(-3)
    const n = [...before].reverse().find((w) => w in NUM)
    return { dishId: p.dish.id, qty: n ? NUM[n] : 1 }
  })
  const merged: MealItem[] = []
  for (const it of items) { const m = merged.find((x) => x.dishId === it.dishId); if (m) m.qty += it.qty; else merged.push({ ...it }) }
  return { items: merged, unknown: picked.length ? [] : [text] }
}
