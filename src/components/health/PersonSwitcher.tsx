import { SegmentedControl } from '@/components/ui/Controls'
import { useSvc } from '@/hooks/useSvc'
import { services } from '@/services'
import { useUi } from '@/stores/ui'

/** Chọn hồ sơ đang xem; luôn hiển thị rõ đang xem dữ liệu của ai. */
export function PersonSwitcher() {
  const { activeMemberId, setActiveMember } = useUi()
  const q = useSvc(['members'], () => services.family.listMembers())
  const members = q.data ?? []
  if (!members.length) return <div className="skeleton h-[56px]" />
  return <SegmentedControl label="Hồ sơ sức khỏe" value={activeMemberId} onChange={setActiveMember} options={members.map((m) => ({ id: m.id, label: m.relationLabel }))} />
}
export function useActiveMember() {
  const stored = useUi((s) => s.activeMemberId)
  const q = useSvc(['members'], () => services.family.listMembers())
  // Hồ sơ lưu từ phiên trước có thể không còn tồn tại → quay về hồ sơ của chính mình.
  const id = q.data && !q.data.some((m) => m.id === stored) ? 'self' : stored
  return { id, member: q.data?.find((m) => m.id === id), members: q.data ?? [] }
}
