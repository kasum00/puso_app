import { LinkButton } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'

export default function ConnectionSuccess() {
  return (
    <main className="px-page-margin pt-16 flex flex-col items-center text-center gap-section flex-1">
      <div className="w-28 h-28 rounded-full bg-stable-surface text-stable flex items-center justify-center"><Icon name="check_circle" filled className="text-[64px]" /></div>
      <div><h1 className="font-headline text-headline-lg">Đã kết nối PUSO Watch</h1><p className="font-body text-body-lg text-secondary-text mt-2">Đồng hồ đã sẵn sàng theo dõi huyết áp, nhịp tim và giấc ngủ cho bạn.</p></div>
      <dl className="w-full bg-card-surface border border-border-subtle rounded-xl divide-y divide-border-subtle text-left">
        {[['Thiết bị', 'PUSO Watch S2 • 8841'], ['Pin hiện tại', '84%'], ['Đồng bộ ban đầu', 'Hoàn tất']].map(([k, v]) => <div key={k} className="flex justify-between p-4"><dt className="font-label text-label-md text-secondary-text">{k}</dt><dd className="font-label text-label-lg tabular-nums">{v}</dd></div>)}
      </dl>
      <LinkButton to="/home" full className="mt-auto">Vào Trang chủ PUSO</LinkButton>
    </main>
  )
}
