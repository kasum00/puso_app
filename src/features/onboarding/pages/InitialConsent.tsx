import { useNavigate } from 'react-router-dom'
import { OnboardingShell } from '../OnboardingShell'
import { Button } from '@/components/ui/Button'
import { ConsentControl } from '@/components/health/ConsentControl'
import { useState } from 'react'
import { useOnboarding } from '@/stores/onboarding'
import { services } from '@/services'

export default function InitialConsent() {
  const nav = useNavigate(); const { consents, set } = useOnboarding(); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const upd = (k: 'vitals' | 'ai' | 'sos', v: boolean) => set({ consents: { ...consents, [k]: v } })
  return (
    <OnboardingShell title="Quyền riêng tư" step={6} back="/onboarding/history" heading="Đồng thuận xử lý dữ liệu" lead="Dữ liệu sức khỏe của bạn được bảo vệ và chỉ chia sẻ khi bạn cho phép. Bạn có thể thay đổi các tùy chọn này bất cứ lúc nào.">
      <div className="flex flex-col gap-3">
        <ConsentControl variant="checkbox" label="Phân tích chỉ số sinh tồn (Bắt buộc)" description="Cho phép PUSO lưu trữ và phân tích nhịp tim, huyết áp, giấc ngủ để hiển thị xu hướng cá nhân." checked={consents.vitals} onChange={(v) => upd('vitals', v)} />
        <ConsentControl variant="checkbox" label="Cảnh báo sớm & PUSO AI" description="Đánh giá nguy cơ đột quỵ và giải thích thay đổi bất thường bằng trợ lý AI." checked={consents.ai} onChange={(v) => upd('ai', v)} />
        <ConsentControl variant="checkbox" label="Hỗ trợ khẩn cấp SOS (mô phỏng)" description="Chia sẻ thẻ y tế với người liên hệ khẩn cấp khi kích hoạt SOS. Bản prototype không gửi yêu cầu cấp cứu thật." checked={consents.sos} onChange={(v) => upd('sos', v)} />
      </div>
      {!consents.vitals && <p role="alert" className="font-label text-label-md text-on-urgent-surface">Cần đồng ý phân tích chỉ số sinh tồn để PUSO hoạt động.</p>}
      {err && <p role="alert" className="font-label text-label-md text-on-urgent-surface">{err}</p>}
      <Button full disabled={!consents.vitals || busy} onClick={async () => { setBusy(true); setErr(''); try { await services.user.saveOnboarding(useOnboarding.getState()); nav('/onboarding/watch') } catch (e) { setErr((e as Error).message || 'Không lưu được hồ sơ. Hãy thử lại.') } finally { setBusy(false) } }}>Đồng ý và hoàn tất hồ sơ</Button>
    </OnboardingShell>
  )
}
