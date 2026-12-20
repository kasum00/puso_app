import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { apiMode, services } from '@/services'
import { DEMO_OTP } from '@/constants/seed'
import { cn } from '@/utils/format'
import { useUi } from '@/stores/ui'

export default function OtpVerification() {
  const nav = useNavigate(); const toast = useUi((s) => s.showToast)
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [left, setLeft] = useState(42)
  const refs = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((v) => v - 1), 1000); return () => clearTimeout(t) }, [left])
  const set = (i: number, v: string) => {
    const d = v.replace(/\D/g, '').slice(-1); const next = [...digits]; next[i] = d; setDigits(next)
    if (d && i < 5) refs.current[i + 1]?.focus()
  }
  const submit = async () => {
    const code = digits.join('')
    if (code.length < 6) { setErr('Vui lòng nhập đủ 6 chữ số.'); return }
    setBusy(true); setErr('')
    try { await services.auth.verifyOtp(code); nav('/onboarding/role', { replace: true }) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <>
      <SubHeader title="Xác thực OTP" back="/register" right={<span className="font-label text-label-md text-secondary-text">Bước 2/5</span>} />
      <main className="px-page-margin flex flex-col gap-section">
        <div><h2 className="font-headline text-headline-lg">Nhập mã 6 chữ số</h2><p className="font-body text-body-md text-secondary-text mt-1">{apiMode === 'http' ? <>Bản trình diễn không gửi SMS thật. Trên laptop chạy <b>XEM_MA_OTP.bat</b> để xem mã 6 số vừa tạo cho số điện thoại của bạn.</> : <>Mã xác thực (mô phỏng) được gửi đến số điện thoại của bạn. Mã demo: <b className="tabular-nums">{DEMO_OTP}</b></>}</p></div>
        <div role="group" aria-label="Mã xác thực 6 chữ số" className="grid grid-cols-6 gap-2">
          {digits.map((d, i) => (
            <input key={i} ref={(el) => { refs.current[i] = el }} inputMode="numeric" maxLength={1} value={d} aria-label={`Chữ số ${i + 1}`} placeholder="•"
              onChange={(e) => set(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus() }}
              className={cn('min-h-[56px] w-full text-center font-metric text-metric-md rounded-md border bg-card-surface outline-none focus:border-primary-deep-teal focus:ring-2 focus:ring-primary-deep-teal/30', err ? 'border-urgent' : 'border-border-subtle')} />
          ))}
        </div>
        {err && <div role="alert" className="bg-urgent-surface text-on-urgent-surface rounded-md p-3 flex gap-2 font-label text-label-md"><Icon name="error" className="text-[1.25rem]" />{err}</div>}
        <div className="flex items-center justify-between"><span className="font-body text-body-md text-secondary-text">Chưa nhận được mã?</span>
          <button type="button" disabled={left > 0} onClick={() => { setLeft(42); services.auth.resendOtp().then(() => toast(apiMode === 'http' ? 'Đã yêu cầu gửi lại mã. Mã có thể mất vài giây để đến.' : 'Đã gửi lại mã (mô phỏng — không có SMS thật). Mã demo: 123456', 'info'), (e: Error) => setErr(e.message)) }} className="font-label text-label-lg text-primary-dark min-h-[48px] disabled:text-missing-data">{left > 0 ? `Gửi lại sau 00:${String(left).padStart(2, '0')}` : 'Gửi lại mã'}</button></div>
        <Button full onClick={() => void submit()} disabled={busy}>{busy ? 'Đang xác thực…' : 'Xác nhận và tiếp tục'}</Button>
      </main>
    </>
  )
}
