import { Link, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { SubHeader } from '@/components/layout/AppHeader'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Controls'
import { services } from '@/services'
import { registerSchema } from '@/utils/validation'

type F = z.infer<typeof registerSchema>
export default function Registration() {
  const nav = useNavigate()
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(registerSchema), defaultValues: { fullName: '', phone: '', email: '', password: '' } })
  const submit = handleSubmit(async (v) => {
    try { await services.auth.register(v); nav('/register/otp') } catch (e) { setError('root', { message: (e as Error).message }) } // lỗi máy chủ (422, 409, 429, mạng) phải hiện ra, không được nuốt
  })
  return (
    <>
      <SubHeader title="Tạo tài khoản" back="/welcome" right={<span className="font-label text-label-md text-secondary-text">Bước 1/6</span>} />
      <main className="px-page-margin flex flex-col gap-section">
        <div><h2 className="font-headline text-headline-lg">Thông tin cơ bản</h2><p className="font-body text-body-md text-secondary-text mt-1">Dùng số điện thoại chính để nhận mã xác thực và cảnh báo.</p></div>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Input label="Họ và tên" autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
          <Input label="Số điện thoại" inputMode="tel" autoComplete="tel" placeholder="0903 842 119" error={errors.phone?.message} {...register('phone')} />
          <Input label="Email (không bắt buộc)" type="email" placeholder="minhanh@example.com" error={errors.email?.message} {...register('email')} />
          <Input label="Mật khẩu" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          {errors.root?.message && <div role="alert" className="bg-urgent-surface text-on-urgent-surface rounded-md p-3 font-label text-label-md">{errors.root.message}</div>}
          <Button type="submit" full disabled={isSubmitting}>Nhận mã xác thực OTP</Button>
        </form>
        <p className="text-center font-body text-body-md">Đã có tài khoản? <Link to="/login" className="text-primary-dark font-label text-label-lg underline">Đăng nhập</Link></p>
      </main>
    </>
  )
}
