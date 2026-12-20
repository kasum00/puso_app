import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { Icon } from '@/components/ui/Icon'
import { services, apiMode } from '@/services'
import { DEMO_ACCOUNT } from '@/constants/seed'
import { loginSchema } from '@/utils/validation'

type F = z.infer<typeof loginSchema>
export default function Login() {
  const nav = useNavigate(); const [err, setErr] = useState('')
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(loginSchema), defaultValues: { phone: '', password: '' } })
  const submit = handleSubmit(async (v) => {
    setErr('')
    try { await services.auth.login(v.phone, v.password); nav('/home', { replace: true }) } catch (e) { setErr((e as Error).message) }
  })
  return (
    <>
      <SubHeader title="Đăng nhập" back="/welcome" />
      <main className="px-page-margin flex flex-col gap-section">
        <div><h2 className="font-headline text-headline-lg">Chào mừng bạn trở lại</h2><p className="font-body text-body-md text-secondary-text mt-1">Nhập số điện thoại hoặc email đã đăng ký với PUSO.</p></div>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Input label="Số điện thoại" inputMode="tel" autoComplete="username" error={errors.phone?.message} {...register('phone')} />
          <Input label="Mật khẩu" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
          {apiMode !== 'http' && <div className="bg-soft-mint rounded-md p-3 font-label text-label-md" data-testid="demo-account"><p className="font-title text-title-md mb-1">Tài khoản mẫu (dữ liệu giả)</p><p>Số điện thoại: <b className="tabular-nums">{DEMO_ACCOUNT.phone}</b></p><p>Mật khẩu: <b>{DEMO_ACCOUNT.password}</b></p><button type="button" className="mt-2 min-h-[44px] underline text-primary-dark font-label text-label-lg" onClick={() => { setValue('phone', DEMO_ACCOUNT.phone); setValue('password', DEMO_ACCOUNT.password) }}>Điền sẵn tài khoản mẫu</button></div>}
          {apiMode === 'http' && <Link to="/register/otp" className="font-label text-label-lg text-primary-dark min-h-[48px] inline-flex items-center self-start">Đăng nhập bằng OTP</Link>}
          {err && <div role="alert" className="bg-urgent-surface text-on-urgent-surface rounded-md p-3 flex gap-2 font-label text-label-md"><Icon name="error" className="text-[1.25rem]" />{err}</div>}
          <Button type="submit" full disabled={isSubmitting}>{isSubmitting ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>
        </form>
        {apiMode === 'http' && <p className="text-center font-body text-body-md">Chưa có tài khoản? <Link to="/register" className="text-primary-dark font-label text-label-lg underline">Tạo tài khoản mới</Link></p>}
      </main>
    </>
  )
}
