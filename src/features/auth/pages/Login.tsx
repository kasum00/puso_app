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
import { loginSchema } from '@/utils/validation'

type F = z.infer<typeof loginSchema>
export default function Login() {
  const nav = useNavigate(); const [err, setErr] = useState('')
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(loginSchema), defaultValues: { phone: apiMode === 'http' ? '' : '0903 842 119', password: '' } })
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
          <Input label="Mật khẩu" type="password" autoComplete="current-password" hint={apiMode === 'http' ? undefined : 'Bản demo: nhập bất kỳ mật khẩu từ 6 ký tự.'} error={errors.password?.message} {...register('password')} />
          <Link to="/register/otp" className="font-label text-label-lg text-primary-dark min-h-[48px] inline-flex items-center self-start">Đăng nhập bằng OTP</Link>
          {err && <div role="alert" className="bg-urgent-surface text-on-urgent-surface rounded-md p-3 flex gap-2 font-label text-label-md"><Icon name="error" className="text-[1.25rem]" />{err}</div>}
          <Button type="submit" full disabled={isSubmitting}>{isSubmitting ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>
        </form>
        <p className="text-center font-body text-body-md">Chưa có tài khoản? <Link to="/register" className="text-primary-dark font-label text-label-lg underline">Tạo tài khoản mới</Link></p>
      </main>
    </>
  )
}
