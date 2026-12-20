import { Select } from '@/components/ui/Controls'
import { services } from '@/services'
import type { MemberId } from '@/types/domain'
import { Live, useLive } from '@/features/plus/live'

/** UI member id → API member id (`me` for the signed-in person). */
export const apiId = (m: MemberId) => (m === 'self' ? 'me' : m)

/** Chọn người trong gia đình PUSO, danh sách lấy từ máy chủ (không có người mẫu). */
export function MemberSelect({ value, onChange, label = 'Xem cho' }: { value: MemberId; onChange: (v: MemberId) => void; label?: string }) {
  const fam = useLive(['family'], () => services.family.listMembers())
  return (
    <Live q={fam} isEmpty={(d) => d.length === 0}>
      {(d) => d.length < 2 ? null : (
        <Select label={label} value={value} onChange={(e) => onChange(e.target.value as MemberId)}>
          {d.map((x) => <option key={x.id} value={x.id}>{x.relationLabel}: {x.fullName}</option>)}
        </Select>)}
    </Live>
  )
}

export function Bar({ label, value, max, unit, warn, range }: { label: string; value: number; max: number; unit: string; warn?: boolean; range?: [number, number] }) {
  const pct = Math.min(100, (value / Math.max(1, max)) * 100)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between font-label text-label-md"><span>{label}</span><span className="tabular-nums">{Math.round(value).toLocaleString('vi-VN')} {unit}{range ? ` / ${range[0]}–${range[1]}` : ` / ${max.toLocaleString('vi-VN')}`}</span></div>
      <div className="h-3 rounded-full bg-missing-surface overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: warn ? '#DC3545' : '#087F75' }} /></div>
    </div>
  )
}
