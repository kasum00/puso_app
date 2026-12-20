import { Link, useNavigate } from 'react-router-dom'
import { MainHeader, SOSPill } from '@/components/layout/AppHeader'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'
import { AccountSecurity } from '../AccountSecurity'
import { USER } from '@/constants/seed'
import { useUi } from '@/stores/ui'
import { useChat } from '@/stores/chat'
import { useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'

function Item({ icon, title, sub, to }: { icon: string; title: string; sub?: ReactNode; to: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 p-4 min-h-[64px] hover:bg-app-background transition-colors duration-state-change">
      <Icon name={icon} className="text-primary-deep-teal text-[1.5rem]" />
      <div className="flex-1 min-w-0"><p className="font-title text-title-md">{title}</p>{sub && <p className="font-label text-label-md text-secondary-text">{sub}</p>}</div>
      <Icon name="chevron_right" className="text-secondary-text" />
    </Link>
  )
}
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">{title}</h2><div className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle overflow-hidden">{children}</div></section>
)
export default function Profile() {
  const qc = useQueryClient() // đăng xuất: xóa toàn bộ dữ liệu sức khỏe đã cache để người dùng sau không thấy
  const nav = useNavigate()
  const me = useSvc(['me'], () => services.auth.getSession())
  const devices = useSvc(['devices'], () => services.device.list())
  const consents = useSvc(['consents'], () => services.consent.list())
  const members = useSvc(['members'], () => services.family.listMembers())
  const risk = useSvc(['risk-profile', 'self'], () => services.riskProfile.get('self'))
  const { textScale, highContrast, simpleMode, voiceGuidance } = useUi()
  const w = devices.data?.[0]
  const granted = consents.data?.filter((c) => c.granted).length ?? 0
  const a11y = [textScale !== 'normal' && (textScale === 'xlarge' ? 'Chữ rất lớn' : 'Chữ lớn'), highContrast && 'Tương phản cao', simpleMode && 'Đơn giản', voiceGuidance && 'Đọc to'].filter(Boolean).join(', ') || 'Mặc định'
  return (
    <>
      <MainHeader title="Cá nhân" actions={<SOSPill />} />
      <main className="px-page-margin flex flex-col gap-section">
        <div className="flex items-center gap-4"><Avatar name={apiMode === 'http' ? (me.data?.user.fullName ?? '?') : USER.fullName} size={64} />
          {apiMode === 'http' ? <div><h2 className="font-title text-title-lg">{me.data?.user.fullName ?? '—'}</h2></div> : <div><h2 className="font-title text-title-lg">{USER.fullName}</h2><p className="font-label text-label-md text-secondary-text">{USER.age > 0 ? `${USER.age} tuổi • ` : ''}Gói {USER.planName}</p></div>}</div>
        <Group title="Sức khỏe & Thiết bị">
          <Item icon="person" title="Thông tin cá nhân" to="/profile/body" />
          <Item icon="insights" title="Hồ sơ nguy cơ dài hạn" to="/profile/risk-profile" sub={risk.data ? `Đã trả lời ${risk.data.inputs.provided + risk.data.inputs.unknown}/${risk.data.inputs.total} mục` : undefined} />
          <Item icon="folder_shared" title="Hồ sơ y tế" to="/records" />
          <Item icon="watch" title="Thiết bị" to="/devices" sub={w ? <span className={w.connected ? 'text-on-stable-surface' : 'text-on-missing-surface'}>{w.model} • Pin {w.batteryPct ?? '—'}% • {w.connected ? 'Đã kết nối' : 'Ngắt kết nối'}</span> : undefined} />
          <Item icon="group" title="Thành viên gia đình" to="/family" sub={`${Math.max(0, (members.data?.length ?? 1) - 1)} người thân đang theo dõi`} />
        </Group>
        <Group title="Quyền riêng tư & Dịch vụ">
          <Item icon="shield" title="Quyền riêng tư" to="/settings/privacy" />
          <Item icon="share" title="Chia sẻ dữ liệu" to="/settings/privacy/sharing" sub={`Đang kiểm soát ${granted} quyền truy cập`} />
          <Item icon="workspace_premium" title="Gói dịch vụ" to="/settings/subscription" sub={apiMode === 'http' ? undefined : USER.planName} />
        </Group>
        <Group title="Trợ năng & Hỗ trợ">
          <Item icon="accessibility_new" title="Trợ năng" to="/settings/accessibility" sub={a11y} />
          <Item icon="help" title="Trung tâm hỗ trợ" to="/help" />
        </Group>
        {apiMode === 'http' && <AccountSecurity />}
        <Button variant="outline" icon="logout" full onClick={async () => { await services.auth.logout(); qc.clear(); useChat.getState().clear(); useUi.getState().setActiveMember('self'); nav('/welcome', { replace: true }) }}>Đăng xuất</Button>
      </main>
    </>
  )
}
