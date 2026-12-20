import { Link } from 'react-router-dom'
import { SubHeader } from '@/components/layout/AppHeader'
import { Icon } from '@/components/ui/Icon'
import { services } from '@/services'
import { MANUAL_METRICS, MANUAL_ORDER, fmtManualValue } from '@/utils/manualMetrics'
import { Note, SafetyLine } from '../components/Bits'
import { Live, useLive } from '../live'

/** Ghi nhanh: mở thẳng màn nhập chỉ số (lưu lên máy chủ, kiểm tra khoảng đo) hoặc nhật ký lối sống. Hiện giá trị gần nhất đã lưu. */
export default function QuickLog() {
  const q = useLive(['manual'], () => services.health.listManual('self'))
  return (
    <>
      <SubHeader title="Ghi nhanh" subtitle="Chỉ số tự đo và lối sống" back="/features" />
      <main className="px-page-margin flex flex-col gap-section">
        <Live q={q}>{(d) => (
          <div className="grid grid-cols-2 gap-3">{MANUAL_ORDER.map((k) => {
            const last = d.filter((x) => x.metric === k).sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0]
            return (
              <Link key={k} to={`/health/manual?metric=${k}`} className="bg-card-surface border border-border-subtle rounded-xl p-3 min-h-[88px] flex flex-col gap-1">
                <Icon name={MANUAL_METRICS[k].icon} className="text-primary-deep-teal" /><span className="font-title text-title-md">{MANUAL_METRICS[k].short}</span>
                <span className="font-label text-label-sm text-secondary-text truncate">{last ? `${fmtManualValue(last)} ${MANUAL_METRICS[k].unit}` : 'Chưa có ghi nhận'}</span>
              </Link>)
          })}</div>)}</Live>
        <Link to="/lifestyle" className="bg-card-surface border border-border-subtle rounded-xl p-3 flex items-center gap-3 min-h-[64px]"><Icon name="self_improvement" className="text-primary-deep-teal" /><span className="flex-1 font-title text-title-md">Vận động, ngủ, ăn uống, căng thẳng</span><Icon name="chevron_right" /></Link>
        <Note>Số liệu tự nhập luôn ghi là “tự nhập”, không bao giờ được coi là số từ thiết bị.</Note>
        <SafetyLine />
      </main>
    </>
  )
}
