import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { Button, LinkButton } from '@/components/ui/Button'
import { eco, type Food, type MealDay } from '@/services/http/companion'
import type { MemberId } from '@/types/domain'
import { LIVE, Live, NoServer, useLive, when } from '@/features/plus/live'
import { Bar, MemberSelect, apiId } from '../kitchenShared'

const MISSING: Record<string, string> = { sex: 'giới tính', birthDate: 'ngày sinh', birth_date: 'ngày sinh', heightCm: 'chiều cao', weightKg: 'cân nặng' }

/** Trả lời bằng tra bảng món ăn của máy chủ và số liệu ngày hôm nay; không để mô hình tự đoán số. */
function answer(q: string, foods: Food[], day: MealDay | undefined) {
  const s = q.toLowerCase()
  if (/(tiểu đường|đái tháo đường|gout|gút|thận|mang thai|bầu|biếng ăn|ăn kiêng chữa)/.test(s)) return 'Chế độ ăn cho bệnh lý cần bác sĩ hoặc chuyên gia dinh dưỡng đặt. PUSO không kê thực đơn điều trị.'
  const d = foods.find((x) => [x.name, ...x.aliases].some((a) => s.includes(a.toLowerCase())))
  if (d && /(calo|kcal|bao nhiêu|muối|natri)/.test(s)) return `${d.name} (${d.portion}, khoảng ${d.grams} g): ${d.kcal} kcal, đạm ${d.proteinG} g, bột đường ${d.carbG} g, béo ${d.fatG} g, natri khoảng ${d.sodiumMg.toLocaleString('vi-VN')} mg.${d.isSample ? ' (Giá trị tham khảo mẫu.)' : ''}`
  if (/(ăn gì|gợi ý|thực đơn|tối nay|trưa nay)/.test(s)) {
    if (!day?.targets) return 'Chưa tính được nhu cầu năng lượng của bạn vì hồ sơ còn thiếu thông tin. Bổ sung trong Hồ sơ sức khỏe rồi hỏi lại.'
    const left = day.targets.energy - day.totals.kcal
    const pool = foods.filter((x) => x.kcal <= Math.max(250, left) && x.sodiumMg <= 800 && x.kcal > 60).sort((a, b) => b.proteinG - a.proteinG).slice(0, 3)
    return `Còn khoảng ${Math.max(0, Math.round(left))} kcal cho hôm nay. Món ít muối có thể chọn: ${pool.map((p) => `${p.name} (${p.kcal} kcal)`).join(', ')}.${day.referral?.length ? ' Với bệnh nền, theo dặn dò riêng của bác sĩ.' : ''}`
  }
  if (/(mặn|muối)/.test(s)) return 'Giới hạn chung của WHO cho người lớn là dưới 2.000 mg natri mỗi ngày (khoảng 5 g muối). Người có bệnh nền theo mức bác sĩ dặn.'
  return 'Bếp PUSO trả lời về calo, muối, đạm của món trong bảng tham khảo và gợi ý trong giới hạn chung. Ví dụ: "phở bò bao nhiêu calo", "tối nay ăn gì".'
}

export default function Kitchen() {
  const [member, setMember] = useState<MemberId>('self')
  const day = useLive(['meals', member], () => eco.mealDay(apiId(member)))
  const foods = useLive(['foods'], () => eco.foods())
  const [q, setQ] = useState(''); const [a, setA] = useState('')
  const ask = (x: string) => setA(answer(x, foods.data ?? [], day.data))
  return (
    <>
      <SubHeader title="Bếp PUSO" subtitle="Ăn đúng cho từng người trong nhà" back="/eco" />
      <main className="px-page-margin flex flex-col gap-section">
        {!LIVE ? <NoServer /> : <MemberSelect value={member} onChange={setMember} />}
        <Live q={day}>
          {(d) => <>
            {d.referral && d.referral.length > 0 && <section className="bg-attention-surface text-on-attention-surface rounded-xl p-4 flex gap-3"><Icon name="stethoscope" /><p className="font-body text-body-md">Hồ sơ có bệnh nền ({d.referral.join(', ')}). PUSO chỉ hiện giới hạn chung của WHO, không kê thực đơn điều trị. Mức riêng do bác sĩ hoặc chuyên gia dinh dưỡng đặt.</p></section>}
            <section className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
              <div className="flex justify-between items-baseline"><h2 className="font-title text-title-lg">Hôm nay {d.date.split('-').reverse().slice(0, 2).join('/')}</h2><span className="font-label text-label-md text-secondary-text">{d.meals.length} bữa đã ghi</span></div>
              {d.targets ? <>
                <Bar label="Năng lượng" value={d.totals.kcal} max={d.targets.energy} unit="kcal" />
                <Bar label="Đạm" value={d.totals.protein} max={d.targets.proteinG[1]} unit="g" range={d.targets.proteinG} />
                <Bar label="Bột đường" value={d.totals.carb} max={d.targets.carbG[1]} unit="g" range={d.targets.carbG} />
                <Bar label="Chất béo" value={d.totals.fat} max={d.targets.fatG[1]} unit="g" range={d.targets.fatG} />
                <Bar label="Natri" value={d.totals.sodiumMg} max={d.targets.sodiumMaxMg} unit="mg" warn={d.totals.sodiumMg > d.targets.sodiumMaxMg} />
              </> : <p className="font-body text-body-md bg-missing-surface rounded-lg p-3">Chưa tính được nhu cầu ngày vì hồ sơ thiếu: {d.targetsMissing.map((k) => MISSING[k] ?? k).join(', ') || 'thông tin cơ thể'}. PUSO không dùng số mặc định.</p>}
              <details className="font-label text-label-sm text-secondary-text"><summary className="cursor-pointer min-h-[32px]">Cách PUSO tính</summary>
                <p>Năng lượng = năng lượng nghỉ (Mifflin–St Jeor) × 1,2 từ giới tính, tuổi, chiều cao và cân nặng bạn đã ghi. Tỷ lệ đạm, bột đường, béo theo AMDR; natri và đường theo WHO.</p>
                <ul className="list-disc pl-4">{Object.values(d.sources).map((x) => <li key={x}>{x}</li>)}</ul>
                {d.foodDataIsSample && <p>Số liệu món ăn hiện là giá trị tham khảo mẫu; bản chính thức nạp Bảng thành phần thực phẩm Việt Nam (Viện Dinh dưỡng).</p>}</details>
              {member === 'self' && <div className="grid grid-cols-2 gap-2"><LinkButton to="/kitchen/log" icon="edit_note">Ghi bữa ăn</LinkButton><LinkButton to="/kitchen/tray" icon="soup_kitchen" variant="soft">Mâm cơm cả nhà</LinkButton></div>}
              {d.meals.length > 0 && <ul className="flex flex-col gap-1">{d.meals.map((m) => <li key={m.id} className="flex justify-between gap-2 font-body text-body-md border-t border-border-subtle pt-2"><span>{m.label}</span><span className="font-label text-label-md text-secondary-text tabular-nums shrink-0">{when(m.eatenAt)} • {Math.round(m.totals.kcal)} kcal</span></li>)}</ul>}
            </section>
          </>}
        </Live>
        {LIVE && <section className="bg-ai-surface border border-ai-border rounded-xl p-4 flex flex-col gap-2">
          <h2 className="font-title text-title-md flex items-center gap-2"><Icon name="chat" />Hỏi Bếp PUSO</h2>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q) }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Phở bò bao nhiêu calo?" className="flex-1 min-h-[48px] rounded-full border border-border-subtle px-4 text-[16px]" aria-label="Câu hỏi về dinh dưỡng" />
            <Button type="submit" icon="send" className="px-4">Hỏi</Button></form>
          <div className="flex flex-wrap gap-2">{['Phở bò bao nhiêu calo?', 'Tối nay ăn gì?'].map((x) => <button key={x} type="button" className="min-h-[36px] px-3 rounded-full bg-card-surface border border-border-subtle font-label text-label-md" onClick={() => { setQ(x); ask(x) }}>{x}</button>)}</div>
          {a && <p className="font-body text-body-md bg-card-surface rounded-lg p-3" aria-live="polite">{a}</p>}
        </section>}
      </main>
    </>
  )
}
