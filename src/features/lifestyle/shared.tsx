import type { LifestylePillar } from '@/types/domain'

/** Sáu trụ cột (sheet Lifestyle_Pillars). Chỉ `activity` và `sleep` có dữ liệu ở Phase 32; còn lại hiện "Chưa khả dụng" — không số liệu, không điểm. */
export const PILLARS: { id: LifestylePillar; icon: string; label: string; blurb: string }[] = [
  { id: 'nutrition', icon: 'nutrition', label: 'Dinh dưỡng', blurb: 'Bữa ăn và thói quen ăn uống bạn tự ghi' },
  { id: 'activity', icon: 'directions_walk', label: 'Vận động', blurb: 'Số bước, phút vận động, loại tập' },
  { id: 'sleep', icon: 'bedtime', label: 'Giấc ngủ', blurb: 'Giờ ngủ, giờ dậy, số lần thức giấc' },
  { id: 'stress', icon: 'self_improvement', label: 'Quản lý căng thẳng', blurb: 'Tự đánh giá căng thẳng, tâm trạng và thư giãn — riêng tư' },
  { id: 'substances', icon: 'smoke_free', label: 'Tránh chất có hại', blurb: 'Thuốc lá, vape, rượu bia, khói thuốc — riêng tư' },
  { id: 'social', icon: 'diversity_3', label: 'Kết nối xã hội', blurb: 'Liên lạc và hoạt động bạn chọn ghi — riêng tư' },
]
export const isPillar = (v: string | undefined): v is LifestylePillar => PILLARS.some((p) => p.id === v)
export type LogPillar = 'nutrition' | 'activity' | 'sleep' | 'stress' | 'substances' | 'social'
export const isLogPillar = (v: string | undefined): v is LogPillar => v === 'nutrition' || v === 'activity' || v === 'sleep' || v === 'stress' || v === 'substances' || v === 'social'
/** Căng thẳng, chất có hại và kết nối xã hội cần scope riêng `lifestyle_sensitive` để người thân đọc (Phase 34–35). */
export const isSensitive = (v: string | undefined): boolean => v === 'stress' || v === 'substances' || v === 'social'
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

/** Nhãn chờ clinical owner duyệt (BD-99): thang 1–5 chỉ có hai đầu "thấp nhất/cao nhất", không gắn nhận định. */
export const SCALE = [1, 2, 3, 4, 5]
export const TRIGGERS: { id: string; label: string }[] = [{ id: 'work', label: 'Công việc' }, { id: 'study', label: 'Học tập' }, { id: 'family', label: 'Gia đình' }, { id: 'money', label: 'Tiền bạc' }, { id: 'health', label: 'Sức khỏe' }, { id: 'relationships', label: 'Các mối quan hệ' }, { id: 'sleep', label: 'Giấc ngủ' }, { id: 'other', label: 'Khác' }]
export const RELAXATIONS: { id: string; label: string }[] = [{ id: 'breathing', label: 'Thở sâu' }, { id: 'meditation', label: 'Thiền' }, { id: 'stretching', label: 'Giãn cơ' }, { id: 'music', label: 'Nghe nhạc' }, { id: 'nature', label: 'Ra ngoài thiên nhiên' }, { id: 'hobby', label: 'Sở thích' }, { id: 'other', label: 'Khác' }]
export const SUBSTANCES: { id: 'tobacco' | 'vaping' | 'alcohol' | 'passive_smoke'; label: string }[] = [{ id: 'tobacco', label: 'Thuốc lá' }, { id: 'vaping', label: 'Vape / thuốc lá điện tử' }, { id: 'alcohol', label: 'Rượu bia' }, { id: 'passive_smoke', label: 'Hít khói thuốc người khác' }]
export const triggerLabel = (id: string) => TRIGGERS.find((x) => x.id === id)?.label ?? ''
export const relaxLabel = (id: string | null | undefined) => RELAXATIONS.find((x) => x.id === id)?.label ?? ''
/** Nhãn người dùng gán cho lần liên lạc họ chọn ghi — không suy từ tin nhắn/danh bạ/vị trí (BD-97). Chờ clinical owner duyệt từ ngữ (BD-99). */
export const SOCIAL_TYPES: { id: string; label: string }[] = [{ id: 'call', label: 'Gọi điện' }, { id: 'video_call', label: 'Gọi video' }, { id: 'message', label: 'Nhắn tin' }, { id: 'visit', label: 'Gặp mặt' }, { id: 'group_activity', label: 'Sinh hoạt nhóm' }, { id: 'volunteering', label: 'Tình nguyện' }, { id: 'other', label: 'Khác' }]
export const SOCIAL_WITH: { id: string; label: string }[] = [{ id: 'family', label: 'Gia đình' }, { id: 'friend', label: 'Bạn bè' }, { id: 'neighbor', label: 'Hàng xóm' }, { id: 'community', label: 'Cộng đồng' }, { id: 'colleague', label: 'Đồng nghiệp' }, { id: 'other', label: 'Khác' }]
export const socialTypeLabel = (id: string | null | undefined) => SOCIAL_TYPES.find((x) => x.id === id)?.label ?? ''
export const socialWithLabel = (id: string | null | undefined) => SOCIAL_WITH.find((x) => x.id === id)?.label ?? ''
export const substanceLabel = (id: string | null | undefined) => SUBSTANCES.find((x) => x.id === id)?.label ?? ''

export const fmtDate = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
export const fmtDateTime = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ ${m % 60 ? `${m % 60} phút` : ''}`.trim() : `${m} phút`)

/** Phase 36: danh mục đóng những gì một mục tiêu có thể đếm (đếm/tổng/trung bình từ ghi nhận tự khai). `limit`: người dùng có thể đặt giới hạn "nhiều nhất" cho chính mình. Không mức đề xuất. */
export const GOAL_MEASURES: Record<LogPillar, { id: string; label: string; unit: string; limit?: boolean }[]> = {
  activity: [{ id: 'steps_total', label: 'Tổng số bước', unit: 'bước' }, { id: 'active_minutes_total', label: 'Tổng phút vận động', unit: 'phút' }, { id: 'workouts', label: 'Số lần tập đã ghi', unit: 'lần' }],
  sleep: [{ id: 'sleep_nights', label: 'Số đêm có ghi giấc ngủ', unit: 'đêm' }, { id: 'sleep_minutes_avg', label: 'Giấc ngủ trung bình mỗi đêm', unit: 'phút' }],
  nutrition: [{ id: 'meals', label: 'Số bữa đã ghi', unit: 'bữa' }, { id: 'vegetable_times', label: 'Số lần ăn rau', unit: 'lần' }, { id: 'fruit_times', label: 'Số lần ăn trái cây', unit: 'lần' }, { id: 'sugary_drink_times', label: 'Số lần uống đồ có đường', unit: 'lần', limit: true }],
  stress: [{ id: 'stress_checkins', label: 'Số lần ghi căng thẳng/tâm trạng', unit: 'lần' }, { id: 'relaxation_minutes', label: 'Tổng phút thư giãn đã khai', unit: 'phút' }, { id: 'relaxation_sessions', label: 'Số lần thư giãn đã ghi', unit: 'lần' }],
  substances: [{ id: 'substance_tobacco', label: 'Thuốc lá (số bạn tự nhập)', unit: '', limit: true }, { id: 'substance_vaping', label: 'Vape (số bạn tự nhập)', unit: '', limit: true }, { id: 'substance_alcohol', label: 'Rượu bia (số bạn tự nhập)', unit: '', limit: true }, { id: 'substance_passive_smoke', label: 'Khói thuốc thụ động (số bạn tự nhập)', unit: '', limit: true }],
  social: [{ id: 'social_contacts', label: 'Số lần liên lạc đã ghi', unit: 'lần' }, { id: 'social_minutes', label: 'Tổng phút liên lạc đã khai', unit: 'phút' }],
}
export const measureOf = (pillar: string, id: string) => GOAL_MEASURES[pillar as LogPillar]?.find((m) => m.id === id)
/** ISO: 1 = Thứ hai … 7 = Chủ nhật. */
export const WEEKDAYS: { id: number; label: string }[] = [{ id: 1, label: 'T2' }, { id: 2, label: 'T3' }, { id: 3, label: 'T4' }, { id: 4, label: 'T5' }, { id: 5, label: 'T6' }, { id: 6, label: 'T7' }, { id: 7, label: 'CN' }]

