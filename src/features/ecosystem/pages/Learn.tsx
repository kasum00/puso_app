import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { COURSES } from '../data'

export default function Learn() {
  return (
    <>
      <SubHeader title="Học cùng PUSO" subtitle="Bài 3 tới 4 phút cho cả nhà" back="/eco" />
      <main className="px-page-margin flex flex-col gap-3">
        {COURSES.map((c) => (
          <Link key={c.id} to={`/learn/${c.id}`} className="bg-card-surface border border-border-subtle rounded-xl p-4 flex gap-3 items-center min-h-[72px]">
            <span className={`w-12 h-12 rounded-full flex items-center justify-center bg-soft-mint text-primary-deep-teal`}><Icon name="school" /></span>
            <span className="flex-1 min-w-0"><span className="block font-title text-title-md">{c.title}</span><span className="block font-label text-label-md text-secondary-text">{c.who} • {c.minutes} phút</span></span><Icon name="chevron_right" />
          </Link>))}
      </main>
    </>
  )
}
