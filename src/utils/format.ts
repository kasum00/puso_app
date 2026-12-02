export const fmtSleep = (min: number) => `${Math.floor(min / 60)}g ${String(min % 60).padStart(2, '0')}p`
export const fmtSync = (min: number | null) => (min === null ? 'Chưa đồng bộ' : min < 1 ? 'Vừa xong' : min < 60 ? `${min} phút trước` : `${Math.floor(min / 60)} giờ trước`)
export const fmtVnd = (n: number) => `${n.toLocaleString('vi-VN')}đ`
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
