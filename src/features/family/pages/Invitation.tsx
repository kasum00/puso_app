import { useNavigate, useSearchParams } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useUi } from '@/stores/ui'

export default function Invitation() {
  const nav = useNavigate(); const [sp] = useSearchParams(); const toast = useUi((s) => s.showToast); const name = sp.get('name')
  return (
    <>
      <SubHeader title="Lời mời gia đình" onBack={() => nav('/family')} />
      <main className="px-page-margin flex flex-col gap-section">
        {name && <div role="status" className="bg-attention-surface text-on-attention-surface rounded-md p-3 font-label text-label-md">Mô phỏng: đây là màn hình {name} sẽ nhìn thấy khi nhận lời mời của bạn.</div>}
        <article className="bg-card-surface border border-border-subtle rounded-xl p-6 flex flex-col items-center text-center gap-3"><Avatar name="Nguyễn Minh Anh" size={72} />
          <h2 className="font-title text-title-lg">Nguyễn Minh Anh mời bạn kết nối</h2><p className="font-body text-body-md text-secondary-text">Để gia đình luôn an tâm khi ở xa và hỗ trợ kịp thời khi cần thiết.</p></article>
        <section className="flex flex-col gap-3"><h2 className="font-title text-title-lg">Bạn luôn nắm quyền kiểm soát</h2>
          <ul className="flex flex-col gap-3"><li className="flex gap-2 font-body text-body-md"><Icon name="check_circle" className="text-stable shrink-0" />Chỉ chia sẻ các chỉ số bạn chọn (ví dụ: nhịp tim, huyết áp, cảnh báo).</li>
            <li className="flex gap-2 font-body text-body-md"><Icon name="lock" className="text-primary-deep-teal shrink-0" />Bạn có thể thay đổi hoặc dừng chia sẻ bất cứ lúc nào.</li></ul></section>
        <div className="flex flex-col gap-2"><Button full onClick={() => { toast('Đã chấp nhận kết nối (mô phỏng)'); nav('/family') }}>Chấp nhận kết nối</Button>
          <Button full variant="outline" onClick={() => { toast('Đã từ chối lời mời', 'info'); nav('/family') }}>Từ chối</Button></div>
      </main>
    </>
  )
}
