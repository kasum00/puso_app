import type { LifestylePillar } from '@/types/domain'

/** Sáu trụ cột (sheet Lifestyle_Pillars). Chỉ `activity` và `sleep` có dữ liệu ở Phase 32; còn lại hiện "Chưa khả dụng" — không số liệu, không điểm. */
export const PILLARS: { id: LifestylePillar; icon: string; label: string; blurb: string }[] = [
  { id: 'nutrition', icon: 'nutrition', label: 'Dinh dưỡng', blurb: 'Ghi bữa ăn của bạn' },
  { id: 'activity', icon: 'directions_walk', label: 'Vận động', blurb: 'Số bước, phút vận động, loại tập' },
  { id: 'sleep', icon: 'bedtime', label: 'Giấc ngủ', blurb: 'Giờ ngủ, giờ dậy, số lần thức giấc' },
  { id: 'stress', icon: 'self_improvement', label: 'Quản lý căng thẳng', blurb: 'Tự đánh giá cảm nhận của bạn' },
  { id: 'substances', icon: 'smoke_free', label: 'Tránh chất có hại', blurb: 'Thuốc lá, rượu bia — riêng tư' },
  { id: 'social', icon: 'diversity_3', label: 'Kết nối xã hội', blurb: 'Liên lạc và hoạt động cùng người thân' },
]
export const isPillar = (v: string | undefined): v is LifestylePillar => PILLARS.some((p) => p.id === v)
export const isLogPillar = (v: string | undefined): v is 'activity' | 'sleep' => v === 'activity' || v === 'sleep'
export const pillarOf = (id: LifestylePillar) => PILLARS.find((p) => p.id === id) as (typeof PILLARS)[number]

export const WORKOUTS: { id: string; label: string }[] = [
  { id: 'walking', label: 'Đi bộ' }, { id: 'running', label: 'Chạy bộ' }, { id: 'cycling', label: 'Đạp xe' }, { id: 'swimming', label: 'Bơi' },
  { id: 'strength', label: 'Tập sức mạnh' }, { id: 'yoga', label: 'Yoga' }, { id: 'other', label: 'Khác' },
]
export const workoutLabel = (id: string | null) => WORKOUTS.find((w) => w.id === id)?.label ?? ''

export const fmtDate = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))
export const fmtDateTime = (iso: string) => new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
export const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ ${m % 60 ? `${m % 60} phút` : ''}`.trim() : `${m} phút`)
