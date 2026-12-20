import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { apiMode } from '@/services'
import { ApiError } from '@/services/http/client'
import { Icon } from '@/components/ui/Icon'

/**
 * Phase 46: every number on these screens comes from the PUSO server (what the person or their band recorded). The preview build has no
 * server, so it shows NO numbers at all — never demo values — and says how to get the real thing.
 */
export const LIVE = apiMode === 'http'

export function useLive<T>(key: QueryKey, fn: () => Promise<T>) {
  return useQuery({ queryKey: ['live', ...key], queryFn: fn, enabled: LIVE, retry: false })
}

/** A write that refreshes the listed queries afterwards and keeps its own error text. */
export function useAct<A extends unknown[], R>(fn: (...a: A) => Promise<R>, refresh: QueryKey[] = []) {
  const qc = useQueryClient(); const [error, setError] = useState<string | null>(null)
  const m = useMutation({
    mutationFn: (a: A) => fn(...a),
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e)),
    onSuccess: async () => { for (const k of refresh) await qc.invalidateQueries({ queryKey: ['live', ...k] }) },
  })
  return { run: (...a: A) => m.mutateAsync(a), busy: m.isPending, error, data: m.data }
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'CONSENT_REQUIRED') return 'Cần bạn đồng ý trước khi lưu mục này.'
    if (e.code === 'DEVICE_NOT_ASSIGNED') return 'Chưa ghép vòng tay PUSO với tài khoản này.'
    if (e.status === 403 || e.status === 404) return 'Bạn không có quyền xem hoặc mục này không tồn tại.'
    return e.message
  }
  return 'Không kết nối được máy chủ PUSO. Thử lại sau.'
}

const box = 'rounded-xl p-4 flex items-start gap-3 font-body text-body-md'
export function NoServer() {
  return (
    <div className={`${box} bg-missing-surface text-on-missing-surface`} role="status">
      <Icon name="cloud_off" />
      <span>Bản xem thử này không nối máy chủ nên <b>không hiện số liệu nào</b>. Dùng gói PUSO đầy đủ (máy chủ + cơ sở dữ liệu) để thấy dữ liệu thật của bạn.</span>
    </div>
  )
}
export function Empty({ children = 'Chưa có dữ liệu.' }: { children?: ReactNode }) {
  return <div className={`${box} bg-card-surface border border-border-subtle text-secondary-text`} role="status"><Icon name="inbox" /><span>{children}</span></div>
}
export function Err({ e }: { e: unknown }) {
  return <div className={`${box} bg-urgent-surface text-on-urgent-surface`} role="alert"><Icon name="error" /><span>{errorText(e)}</span></div>
}
export function Loading() { return <p className="font-label text-label-md text-secondary-text" role="status">Đang tải…</p> }
export function FormError({ text }: { text: string | null }) {
  return text ? <p className="font-label text-label-md text-on-urgent-surface bg-urgent-surface rounded-lg p-2" role="alert">{text}</p> : null
}

/** Renders the four honest states of a server read. */
export function Live<T>({ q, empty, isEmpty, children }: { q: { data?: T; isLoading: boolean; error: unknown }; empty?: ReactNode; isEmpty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (!LIVE) return <NoServer />
  if (q.isLoading) return <Loading />
  if (q.error) return <Err e={q.error} />
  if (q.data === undefined || (isEmpty && isEmpty(q.data))) return <Empty>{empty}</Empty>
  return <>{children(q.data)}</>
}

export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '')
export const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`
