/** Test fixtures for the client-side engine tests only. Not used by any screen: screens read foods, doses and readings from the server. */
import type { Dish } from './nutrition'
import type { CaseData } from './council'

const D = (id: string, name: string, aliases: string[], portion: string, grams: number, kcal: number, protein: number, carb: number, fat: number, sodiumMg: number, sugarG: number, tags: string[] = []): Dish => ({ id, name, aliases, portion, grams, kcal, protein, carb, fat, sodiumMg, sugarG, tags })
export const DISHES: Dish[] = [
  D('pho-bo', 'Phở bò', ['phở', 'pho bo', 'tô phở'], '1 tô', 500, 430, 24, 55, 12, 1700, 3, ['nước dùng']),
  D('bun-bo', 'Bún bò Huế', ['bún bò', 'bun bo'], '1 tô', 550, 480, 26, 58, 15, 1900, 3, ['nước dùng', 'cay']),
  D('com-tam', 'Cơm tấm sườn', ['cơm tấm', 'cơm sườn', 'com tam'], '1 đĩa', 400, 620, 30, 75, 22, 1250, 6, ['chiên nướng']),
  D('banh-mi', 'Bánh mì thịt', ['bánh mì', 'banh mi'], '1 ổ', 200, 450, 18, 52, 18, 950, 5),
  D('xoi', 'Xôi xéo', ['xôi', 'xoi'], '1 gói', 200, 410, 9, 70, 10, 350, 2),
  D('com-trang', 'Cơm trắng', ['cơm', 'bát cơm', 'com'], '1 bát', 150, 195, 4, 43, 0.5, 2, 0),
  D('ca-kho', 'Cá kho tộ', ['cá kho', 'ca kho'], '1 khúc', 100, 190, 18, 6, 10, 900, 5, ['kho mặn']),
  D('thit-kho', 'Thịt kho trứng', ['thịt kho', 'thit kho'], '1 phần', 150, 330, 20, 6, 25, 950, 6, ['kho mặn']),
  D('rau-luoc', 'Rau muống luộc', ['rau luộc', 'rau muống', 'rau'], '1 đĩa', 150, 35, 3, 5, 0.3, 80, 1, ['rau']),
  D('canh-chua', 'Canh chua cá', ['canh chua'], '1 bát', 300, 120, 12, 10, 3, 800, 6, ['nước dùng']),
  D('canh-rau', 'Canh rau ngót thịt băm', ['canh rau', 'canh'], '1 bát', 250, 80, 7, 4, 4, 450, 1, ['nước dùng']),
  D('dau-phu', 'Đậu phụ sốt cà chua', ['đậu phụ', 'đậu sốt'], '1 phần', 150, 170, 12, 8, 10, 400, 4),
  D('ga-luoc', 'Gà luộc', ['thịt gà', 'gà'], '1 phần', 100, 200, 25, 0, 11, 80, 0),
  D('trung-luoc', 'Trứng gà luộc', ['trứng', 'quả trứng'], '1 quả', 50, 75, 6, 0.6, 5, 70, 0),
  D('chao-ga', 'Cháo gà', ['cháo'], '1 bát', 350, 260, 15, 38, 5, 750, 1, ['dễ nuốt']),
  D('mi-tom', 'Mì tôm', ['mì gói', 'mì tôm'], '1 gói', 75, 350, 7, 47, 15, 1500, 3, ['chế biến sẵn']),
  D('nuoc-mam', 'Nước mắm chấm', ['nước mắm', 'nước chấm'], '1 thìa canh', 15, 10, 1, 1, 0, 1100, 1, ['nước chấm']),
  D('sua-chua', 'Sữa chua không đường', ['sữa chua'], '1 hộp', 100, 60, 4, 5, 3, 50, 4),
  D('chuoi', 'Chuối', ['quả chuối'], '1 quả', 100, 90, 1, 23, 0.3, 1, 12),
  D('tra-da', 'Trà đá', ['trà', 'cốc trà'], '1 cốc', 250, 0, 0, 0, 0, 5, 0),
  D('tra-sua', 'Trà sữa trân châu', ['trà sữa'], '1 cốc', 500, 420, 3, 70, 14, 150, 50, ['đồ uống ngọt']),
  D('ca-phe-sua', 'Cà phê sữa đá', ['cà phê sữa', 'cà phê'], '1 cốc', 200, 130, 2, 22, 4, 40, 20, ['đồ uống ngọt']),
  D('goi-cuon', 'Gỏi cuốn', ['gỏi cuốn', 'nem cuốn'], '2 cuốn', 200, 220, 12, 32, 4, 500, 3),
  D('ca-hap', 'Cá hấp gừng', ['cá hấp'], '1 phần', 150, 180, 28, 2, 6, 300, 1, ['ít muối']),
]


/** Ví dụ cấu hình do bác sĩ điều trị nhập trong hồ sơ (bản demo). PUSO không có giá trị mặc định. */
export const DOCTOR_RANGE_DEMO = { sysMin: 100, sysMax: 150, setBy: 'BS. Lê Hoàng (ví dụ cấu hình do bác sĩ nhập)' }

/** 14 ngày gần nhất của Bố (dữ liệu giả lập). */
export const WEEK_BP = [
  { d: '19/11', taken: true, sys: 131 }, { d: '20/11', taken: true, sys: 129 }, { d: '21/11', taken: false, sys: 146 }, { d: '22/11', taken: true, sys: 133 },
  { d: '23/11', taken: true, sys: 130 }, { d: '24/11', taken: true, sys: 128 }, { d: '25/11', taken: false, sys: 149 }, { d: '26/11', taken: false, sys: 152 },
  { d: '27/11', taken: true, sys: 136 }, { d: '28/11', taken: true, sys: 132 }, { d: '29/11', taken: true, sys: 134 }, { d: '30/11', taken: false, sys: 147 },
  { d: '01/12', taken: true, sys: 138 }, { d: '02/12', taken: true, sys: 142 },
]

export function fatherCase(chair?: { score: number; below?: boolean }): CaseData {
  const last7 = WEEK_BP.slice(-7)
  return {
    member: { name: 'Nguyễn Văn Minh', age: 68, conditions: ['Tăng huyết áp', 'Rối loạn mỡ máu'] },
    bp: last7.map((b, i) => ({ ref: `bp-${i}`, date: b.d, sys: b.sys, dia: Math.round(b.sys * 0.62) })), baselineSys: 128, doctorSysMax: DOCTOR_RANGE_DEMO.sysMax,
    doses: last7.flatMap((b, i) => [{ ref: `dose-a-${i}`, date: b.d, med: 'Amlodipine', taken: b.taken }, { ref: `dose-b-${i}`, date: b.d, med: 'Atorvastatin', taken: true }]),
    meals: last7.map((b, i) => ({ ref: `meal-${i}`, date: b.d, sodiumMg: [1800, 2600, 1900, 2400, 1700, 2900, 2100][i] })),
    chairStand: chair ? { ref: 'steadi-1', date: '02/12', score: chair.score, below: chair.below } : { ref: 'steadi-1', date: '02/12', score: 10, below: true },
    falls: [], steps: last7.map((b, i) => ({ ref: `steps-${i}`, date: b.d, steps: [3400, 2900, 3800, 3100, 2600, 3300, 3150][i] })),
  }
}
