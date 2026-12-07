import { useState } from 'react'
import { SubHeader } from '@/components/layout/AppHeader'
import { CareTaskRow } from '@/components/health/HealthCards'
import { IconButton, Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Controls'
import { BottomSheet } from '@/components/ui/Overlays'
import { EmptyState, QueryBoundary } from '@/components/ui/States'
import { useAct, useSvc } from '@/hooks/useSvc'
import { apiMode, services } from '@/services'

export default function CareTasks() {
  const q = useSvc(['tasks'], () => (apiMode === 'http' ? Promise.resolve([]) : services.family.listTasks()))
  const toggle = useAct(services.family.toggleTask, { success: 'Đã cập nhật việc chăm sóc' }); const add = useAct(services.family.addTask, { success: 'Đã thêm việc chăm sóc' })
  const [open, setOpen] = useState(false); const [title, setTitle] = useState(''); const [member, setMember] = useState('father'); const [err, setErr] = useState('')
  return (
    <>
      <SubHeader title="Việc chăm sóc gia đình" subtitle={apiMode === 'http' ? undefined : 'Hôm nay • 02/12/2026'} back="/family" right={apiMode === 'http' ? undefined : <IconButton icon="add" label="Thêm việc chăm sóc" className="text-primary-deep-teal" onClick={() => setOpen(true)} />} />
      <main className="px-page-margin flex flex-col gap-section">
        {apiMode === 'http' && <EmptyState icon="task_alt" title="Việc chăm sóc chưa khả dụng" body="Máy chủ chưa hỗ trợ giao và theo dõi việc chăm sóc (cần quyết định về quyền ghi thay người thân). PUSO không lưu việc nào ở bản này." />}
        {apiMode !== 'http' && <QueryBoundary q={q}>{(all) => {
          const list = all.filter((t) => t.memberId !== 'self'); const todo = list.filter((t) => !t.done); const done = list.filter((t) => t.done)
          const row = (t: (typeof list)[number]) => <CareTaskRow key={t.id} icon={t.icon ?? 'task_alt'} title={t.title} meta={`${t.memberId === 'father' ? 'Bố' : 'Mẹ'} • Phụ trách: ${t.assignee} • ${t.dueLabel}`} done={t.done} onToggle={() => void toggle.run(t.id)} />
          return (<>
            <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Cần thực hiện hôm nay</h2>{todo.length ? <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{todo.map(row)}</ul> : <EmptyState icon="task_alt" title="Đã xong hết việc hôm nay" body="Chưa còn việc nào cần thực hiện." />}</section>
            <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Đã hoàn thành</h2>{done.length ? <ul className="bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle">{done.map(row)}</ul> : <p className="font-body text-body-md text-secondary-text">Chưa có việc nào hoàn thành.</p>}</section></>)
        }}</QueryBoundary>}
        <BottomSheet open={open} onClose={() => setOpen(false)} title="Thêm việc chăm sóc">
          <div className="flex flex-col gap-4">
            <Input label="Nội dung" value={title} onChange={(e) => setTitle(e.target.value)} error={err} placeholder="Nhắc bố uống thuốc tối" />
            <Select label="Cho ai" value={member} onChange={(e) => setMember(e.target.value)}><option value="father">Bố</option><option value="mother">Mẹ</option></Select>
            <Button full onClick={async () => { if (title.trim().length < 3) { setErr('Vui lòng nhập nội dung việc cần làm'); return } await add.run({ memberId: member, title, assignee: 'Minh Anh', dueLabel: 'Hôm nay' }); setTitle(''); setErr(''); setOpen(false) }}>Thêm việc</Button>
          </div>
        </BottomSheet>
      </main>
    </>
  )
}
