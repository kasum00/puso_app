import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
/** Phase 39: bỏ bước "Tiền sử bệnh lý" khỏi luồng đăng ký (hỏi sau trong Hồ sơ nguy cơ dài hạn hoặc đọc từ giấy tờ) — còn 5 bước. */
export const ONBOARDING_STEPS = 5
import { SubHeader } from '@/components/layout/AppHeader'
/** `step` vắng mặt = màn chỉnh sửa sau đăng ký (không có "Bước x/5", không có thanh tiến độ). */
export function OnboardingShell({ title, step, back, heading, lead, children }: { title: string; step?: number; back?: string; heading: string; lead: string; children: ReactNode }) {
  const nav = useNavigate()
  // Các bước đăng ký đi lùi theo đúng thứ tự bước. Bước đầu sau khi tạo tài khoản (chọn vai trò) không có nút quay lại:
  // quay về OTP/đăng ký sau khi đã xác thực là sai (tài khoản đã được tạo).
  return (
    <>
      <SubHeader title={title} hideBack={!back} onBack={back ? () => nav(back, { replace: true }) : undefined} right={step ? <span className="font-label text-label-md text-secondary-text tabular-nums">Bước {step}/{ONBOARDING_STEPS}</span> : undefined} />
      {step && <div className="px-page-margin" role="progressbar" aria-valuemin={1} aria-valuemax={ONBOARDING_STEPS} aria-valuenow={step} aria-label={`Bước ${step} trên ${ONBOARDING_STEPS}`}>
        <div className="h-1.5 rounded-full bg-border-subtle overflow-hidden"><div className="h-full bg-primary-deep-teal rounded-full" style={{ width: `${(step / ONBOARDING_STEPS) * 100}%` }} /></div></div>}
      <main className="px-page-margin pt-6 flex flex-col gap-section">
        <div><h2 className="font-headline text-headline-lg text-balance">{heading}</h2><p className="font-body text-body-md text-secondary-text mt-1 text-pretty">{lead}</p></div>
        {children}
      </main>
    </>
  )
}
