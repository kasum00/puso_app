import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useUi } from '@/stores/ui'

/** Đọc dữ liệu qua service layer. Demo state "error"/"loading" được áp dụng ngay ở đây. */
export function useSvc<T>(key: readonly unknown[], fn: () => Promise<T>, opts?: { enabled?: boolean }) {
  const demo = useUi((s) => s.demoState)
  const q = useQuery({ queryKey: key, queryFn: fn, retry: false, enabled: opts?.enabled ?? true })
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') {
    if (demo === 'loading') return { ...q, data: undefined, isLoading: true, isError: false, error: null } as typeof q
    if (demo === 'error') return { ...q, data: undefined, isLoading: false, isError: true, error: new Error('Lỗi mô phỏng: không thể tải dữ liệu.') } as typeof q
  }
  return q
}

/** Ghi dữ liệu và làm mới toàn bộ truy vấn để các màn hình liên quan cập nhật. */
export function useAct<A extends unknown[], R>(fn: (...a: A) => Promise<R>, opts?: { success?: string }) {
  const qc = useQueryClient()
  const toast = useUi((s) => s.showToast)
  const m = useMutation({
    mutationFn: (a: A) => fn(...a),
    onSuccess: () => { void qc.invalidateQueries(); if (opts?.success) toast(opts.success, 'success') },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  return {
    run: (...a: A) => m.mutateAsync(a).catch(() => undefined),
    /** Như `run` nhưng trả về true/false — dùng khi chỉ điều hướng tiếp sau khi thao tác thật sự thành công. */
    attempt: (...a: A) => m.mutateAsync(a).then(() => true, () => false),
    pending: m.isPending, error: m.error as Error | null,
  }
}
