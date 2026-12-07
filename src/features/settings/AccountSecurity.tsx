/** Màn 20/21 (máy chủ): đổi mật khẩu và yêu cầu xóa tài khoản. Mật khẩu chỉ nằm trong state cục bộ, không ghi log/URL. */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { services } from '@/services'
import { session } from '@/services/http/client'
import { useChat } from '@/stores/chat'
import { useUi } from '@/stores/ui'

export function AccountSecurity() {
  const nav = useNavigate(); const qc = useQueryClient()
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const [delPw, setDelPw] = useState(''); const [confirmDel, setConfirmDel] = useState(false); const [delMsg, setDelMsg] = useState(''); const [delErr, setDelErr] = useState('')
  const change = async () => {
    setErr(''); setMsg('')
    if (next.length < 8) { setErr('Mật khẩu mới cần ít nhất 8 ký tự.'); return }
    setBusy(true)
    try { await services.auth.changePassword(cur, next); setCur(''); setNext(''); setMsg('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.') } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const del = async () => {
    setDelErr('')
    if (!confirmDel) { setConfirmDel(true); return }
    setBusy(true)
    try {
      const r = await services.auth.requestDeletion(delPw); setDelMsg(`Đã ghi nhận yêu cầu xóa tài khoản, dự kiến ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' }).format(new Date(r.scheduledFor))}.`)
      session.end(); qc.clear(); useChat.getState().clear(); useUi.getState().setActiveMember('self'); nav('/welcome', { replace: true })
    } catch (e) { setDelErr((e as Error).message); setConfirmDel(false) } finally { setBusy(false) }
  }
  return (
    <section className="flex flex-col gap-3" aria-label="Tài khoản và bảo mật">
      <h2 className="font-title text-title-lg">Tài khoản & bảo mật</h2>
      <div className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
        <h3 className="font-title text-title-md">Đổi mật khẩu</h3>
        <Input label="Mật khẩu hiện tại" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <Input label="Mật khẩu mới" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={err || undefined} />
        <Button disabled={busy || !cur || !next} onClick={change}>Đổi mật khẩu</Button>
        {msg && <p role="status" className="font-label text-label-md text-on-stable-surface">{msg}</p>}
      </div>
      <div className="bg-card-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-3">
        <h3 className="font-title text-title-md">Xóa tài khoản</h3>
        <p className="font-label text-label-md text-secondary-text">Yêu cầu xóa được hoãn 30 ngày. Bạn sẽ bị đăng xuất ngay; dữ liệu chưa bị xóa trong thời gian này.</p>
        <Input label="Mật khẩu hiện tại" type="password" autoComplete="current-password" value={delPw} onChange={(e) => { setDelPw(e.target.value); setConfirmDel(false) }} error={delErr || undefined} />
        <Button variant="outline" disabled={busy || !delPw} onClick={del}>{confirmDel ? 'Xác nhận xóa tài khoản' : 'Yêu cầu xóa tài khoản'}</Button>
        {delMsg && <p role="status" className="font-label text-label-md">{delMsg}</p>}
      </div>
    </section>
  )
}
