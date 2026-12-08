import type { LifestylePillar } from '@/types/domain'

/** Sáu trụ cột (sheet Lifestyle_Pillars). Chỉ `activity` và `sleep` có dữ liệu ở Phase 32; còn lại hiện "Chưa khả dụng" — không số liệu, không điểm. */
export const PILLARS: { id: LifestylePillar; icon: string; label: string; blurb: string }[] = [
  { id: 'nutrition', icon: 'nutrition', label: 'Dinh dưỡng', blurb: 'Bữa ăn và thói quen ăn uống bạn tự ghi' },
  { id: 'activity', icon: 'directions_walk', label: 'Vận động', blurb: 'Số bước, phút vận động, loại tập' },
  { id: 'sleep', icon: 'bedtime', label: 'Giấc ngủ', blurb: 'Giờ ngủ, giờ dậy, số lần thức giấc' },
  { id: 'stress', icon: 'self_improvement', label: 'Quản lý căng thẳng', blurb: 'Tự đánh giá cảm nhận của bạn' },
  { id: 'substances', icon: 'smoke_free', label: 'Tránh chất có hại', blurb: 'Thuốc lá, rượu bia — riêng tư' },
  { id: 'social', icon: 'diversity_3', label: 'Kết nối xã hội', blurb: 'Liên lạc và hoạt động cùng người thân' },
]
export const isPillar = (v: string | undefined): v is LifestylePillar => PILLARS.some((p) => p.id === v)
export type LogPillar = 'nutrition' | 'activity' | 'sleep'
export const isLogPillar = (v: string | undefined): v is LogPillar => v === 'nutrition' || v === 'activity' || v === 'sleep'
export const pillarOf = (id: LifestylePillar) => PILLARS.find((p) => p.id === id) as (typeof PILLARS)[number]

export const WORKOUTS: { id: string; label: string }[] = [
  { id: 'walking', label: 'Đi bộ' }, { id: 'running', label: 'Chạy bộ' }, { id: 'cycling', label: 'Đạp xe' }, { id: 'swimming', label: 'Bơi' },
  { id: 'strength', label: 'Tập sức mạnh' }, { id: 'yoga', label: 'Yoga' }, { id: 'other', label: 'Khác' },
]
export const workoutLabel = (id: string | null) => WORKOUTS.find((w) => w.id === id)?.label ?? ''

/** Nhãn người dùng gán cho bữa ăn — không phải dữ liệu dinh dưỡng, không phán xét (BD-100). */
export const MEAL_TYPES: { id: string; label: string }[] = [{ id: 'breakfast', label: 'Bữa sáng' }, { id: 'lunch', label: 'Bữa trưa' }, { id: 'dinner', label: 'Bữa tối' }, { id: 'snack', label: 'Bữa phụ' }]
export const FOOD_GROUPS: { id: string; label: string }[] = [
  { id: 'vegetables', label: 'Rau' }, { id: 'fruit', label: 'Trái cây' }, { id: 'grains_starch', label: 'Cơm, bún, bánh mì' }, { id: 'protein', label: 'Thịt, cá, trứng, đậu' }, { id: 'dairy', label: 'Sữa' },
  { id: 'salty_or_processed', label: 'Món mặn / chế biến sẵn' }, { id: 'sugary_drink', label: 'Đồ uống có đường' }, { id: 'fried_or_fatty', label: 'Món chiên / nhiều dầu mỡ' }, { id: 'other', label: 'Khác' },
]
export const PORTIONS: { id: string; label: string }[] = [{ id: 'small', label: 'Ít hơn thường lệ' }, { id: 'medium', label: 'Như thường lệ' }, { id: 'large', label: 'Nhiều hơn thường lệ' }]
export const HABITS: { id: 'vegetableTimes' | 'fruitTimes' | 'sugaryDrinkTimes' | 'saltyFoodTimes'; label: string }[] = [
  { id: 'vegetableTimes', label: 'Số lần ăn rau' }, { id: 'fruitTimes', label: 'Số lần ăn trái cây' }, { id: 'sugaryDrinkTimes', label: 'Số lần uống đồ có đường' }, { id: 'saltyFoodTimes', label: 'Số lần ăn món mặn / chế biến sẵn' },
]
const lab = (xs: { id: string; label: string }[], id: string | null | undefined) => xs.find((x) => x.id === id)?.label ?? ''
export const mealTypeLabel = (id: string | null | undefined) => lab(MEAL_TYPES, id)
export const groupLabel = (id: string) => lab(FOOD_GROUPS, id)
export const portionLabel = (id: string | null | undefined) => lab(PORTIONS, id)

export const fmtDate = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
export const fmtDateTime = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ ${m % 60 ? `${m % 60} phút` : ''}`.trim() : `${m} phút`)
