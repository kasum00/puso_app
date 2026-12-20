import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { useUi } from '@/stores/ui'
import { services } from '@/services'
import { eco, type Food } from '@/services/http/companion'
import type { FamilyMember } from '@/types/domain'
import { FormError, LIVE, Live, NoServer, useAct, useLive } from '@/features/plus/live'
import { apiId } from '../kitchenShared'

const TRAY = ['com-trang', 'ca-kho', 'thit-kho', 'canh-chua', 'canh-rau', 'rau-luoc', 'dau-phu', 'ga-luoc', 'ca-hap', 'nuoc-mam']
const SHOP: Record<string, string[]> = {
  'com-trang': ['Gạo'], 'ca-kho': ['Cá basa hoặc cá lóc', 'Nước màu, tiêu'], 'thit-kho': ['Thịt ba chỉ', 'Trứng vịt'], 'canh-chua': ['Cá', 'Dứa, cà chua, giá, me'],
  'canh-rau': ['Rau ngót', 'Thịt nạc băm'], 'rau-luoc': ['Rau muống'], 'dau-phu': ['Đậu phụ', 'Cà chua'], 'ga-luoc': ['Gà ta'], 'ca-hap': ['Cá', 'Gừng, hành'], 'nuoc-mam': ['Nước mắm'],
}

/** Năng lượng còn lại hôm nay của một người, đúng như máy chủ trả về (không có thì nói rõ vì sao). */
function Left({ m }: { m: FamilyMember }) {
  const day = useLive(['meals', m.id], () => eco.mealDay(apiId(m.id)))
  return (
    <li className="flex justify-between gap-2 font-body text-body-md border-t border-border-subtle pt-2">
      <span>{m.relationLabel}: {m.fullName}</span>
      <span className="font-label text-label-md text-secondary-text tabular-nums text-right">
        {day.isLoading ? 'Đang tải…' : day.error ? 'Không được xem' : day.data?.targets ? `còn ~${Math.max(0, Math.round(day.data.targets.energy - day.data.totals.kcal))} kcal hôm nay` : 'hồ sơ chưa đủ để tính'}
      </span>
    </li>
  )
}

/** Một mâm chung cho cả nhà: món lấy từ bảng của máy chủ, nhu cầu từng người lấy từ hồ sơ của họ. Không chia khẩu phần theo quy tắc tự đặt. */
export default function FamilyTray() {
  const foods = useLive(['foods'], () => eco.foods())
  const fam = useLive(['family'], () => services.family.listMembers())
  const [pick, setPick] = useState<string[]>([]); const toast = useUi((u) => u.showToast)
  const save = useAct((items: { foodId: string; qty: number }[]) => eco.addMeal({ items }, 'pick'), [['meals']])
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const list = (foods.data ?? []).filter((f) => TRAY.includes(f.id))
  const chosen: Food[] = list.filter((f) => pick.includes(f.id))
  const shopping = [...new Set(pick.flatMap((id) => SHOP[id] ?? []))]
  return (
    <>
      <SubHeader title="Mâm cơm cả nhà" subtitle="Một mâm chung, nhu cầu từng người" back="/kitchen" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <>
          <Live q={foods} isEmpty={() => list.length === 0} empty="Bảng món ăn trên máy chủ đang trống.">
            {() => <section className="flex flex-col gap-2"><h2 className="font-title text-title-lg">Hôm nay nấu gì?</h2>
              <div className="flex flex-wrap gap-2">{list.map((d) => { const on = pick.includes(d.id); return <button key={d.id} type="button" aria-pressed={on} onClick={() => toggle(d.id)} className={`min-h-[44px] px-3 rounded-full font-label text-label-lg border ${on ? 'bg-primary-deep-teal text-white border-primary-deep-teal' : 'bg-card-surface border-border-subtle'}`}>{d.name}</button> })}</div></section>}
          </Live>
          {chosen.length > 0 && <section className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-2">
            <h2 className="font-title text-title-md">Mỗi món một phần thông dụng</h2>
            <ul className="flex flex-col gap-1">{chosen.map((d) => <li key={d.id} className="flex justify-between font-body text-body-md"><span>{d.name} ({d.portion})</span><span className="font-label text-label-md text-secondary-text tabular-nums">{d.kcal} kcal • natri {d.sodiumMg.toLocaleString('vi-VN')} mg</span></li>)}</ul>
            {chosen.some((d) => d.isSample) && <p className="font-label text-label-sm text-secondary-text">Giá trị tham khảo mẫu, chờ Bảng thành phần thực phẩm Việt Nam.</p>}
            <Button variant="soft" icon="check" disabled={save.busy} onClick={() => void save.run(chosen.map((d) => ({ foodId: d.id, qty: 1 }))).then(() => toast('Đã ghi bữa ăn của bạn', 'success')).catch(() => undefined)}>Tôi đã ăn mâm này</Button>
            <FormError text={save.error} />
          </section>}
          <section className="flex flex-col gap-1"><h2 className="font-title text-title-md">Nhu cầu còn lại của từng người</h2>
            <Live q={fam} isEmpty={(d) => d.length === 0}>{(d) => <ul className="flex flex-col gap-1">{d.map((m) => <Left key={m.id} m={m} />)}</ul>}</Live>
            <p className="font-label text-label-sm text-secondary-text">Người có bệnh nền: theo mức muối và năng lượng bác sĩ dặn. Bạn chỉ thấy người thân đã cho phép xem mục ăn uống.</p></section>
          {shopping.length > 0 && <section className="bg-soft-mint rounded-xl p-4"><h2 className="font-title text-title-md flex items-center gap-2"><Icon name="shopping_basket" />Đi chợ</h2>
            <ul className="list-disc pl-5 font-body text-body-md">{shopping.map((i) => <li key={i}>{i}</li>)}</ul></section>}
        </>}
      </main>
    </>
  )
}
