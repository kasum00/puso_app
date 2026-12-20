/**
 * The ONE HTTP client of the app (FRONTEND_API_MAPPING §1, §3.1). Typed errors from RFC 9457 problems; Bearer access token kept in memory only;
 * refresh-token rotation is single-flight in a tab (shared promise) and across tabs (Web Locks + BroadcastChannel); `SESSION_REVOKED` ends the
 * session locally at once. Nothing here falls back to mock data: a failed request is an error the UI must show.
 */
import { AccessDeniedError } from '@/services/access/policy'
import type { AccessScope, MemberId } from '@/types/domain'

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extras: { retryAfter?: number; errors?: { field: string; message: string }[]; purpose?: string } = {}) {
    super(message)
    this.name = 'ApiError'
  }
}
/** The server could not be reached at all (offline, DNS, CORS, timeout): distinct from an API answer. */
export class NetworkError extends Error { constructor() { super('Không kết nối được máy chủ. Hãy kiểm tra mạng và thử lại.'); this.name = 'NetworkError' } }

export const API_BASE = (import.meta.env?.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'
const REFRESH_PATH = '/auth/refresh'
const SAFE_RETRY = new Set(['GET', 'PUT', 'DELETE', 'HEAD'])

let accessToken: string | null = null
let tokenVersion = 0
let onSessionEnd: () => void = () => undefined
let refreshing: Promise<string | null> | null = null

const channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('puso-auth')
channel?.addEventListener('message', (e: MessageEvent<{ type: string; token?: string }>) => {
  if (e.data.type === 'token' && e.data.token) { accessToken = e.data.token; tokenVersion++ }
  if (e.data.type === 'logout') endSessionLocally(false)
})

export const session = {
  /** Registered once by the app: clear query cache, chat, redirect. Called on logout, SESSION_REVOKED and failed refresh. */
  onEnd(fn: () => void) { onSessionEnd = fn },
  setToken(t: string | null) { accessToken = t; tokenVersion++ },
  hasToken: () => accessToken !== null,
  /** Local logout; broadcast tells the other tabs. */
  end() { endSessionLocally(true) },
}
function endSessionLocally(broadcast: boolean) {
  accessToken = null; tokenVersion++; refreshing = null
  if (broadcast) channel?.postMessage({ type: 'logout' })
  onSessionEnd()
}

function problemOf(res: Response, body: unknown): ApiError {
  const p = (body && typeof body === 'object' ? body : {}) as { code?: string; detail?: string; title?: string; errors?: { field: string; message: string }[]; purpose?: string; memberId?: string; scope?: string }
  const retry = Number(res.headers.get('retry-after'))
  // 422: máy chủ trả lý do cụ thể trong `errors` (ví dụ mật khẩu quá phổ biến). Hiện lý do đó thay vì chỉ tiêu đề chung.
  const firstReason = res.status === 422 && Array.isArray(p.errors) ? p.errors.find((e) => e && typeof e.message === 'string' && e.message)?.message : undefined
  const msg = p.detail ?? (firstReason ? `${p.title ?? 'Dữ liệu không hợp lệ'}: ${firstReason}` : p.title) ?? `Lỗi ${res.status}`
  const err = new ApiError(res.status, p.code ?? `HTTP_${res.status}`, msg, { retryAfter: Number.isFinite(retry) && retry > 0 ? retry : undefined, errors: p.errors, purpose: p.purpose })
  return Object.assign(err, { memberId: p.memberId, scope: p.scope })
}
/** PERMISSION_DENIED keeps the existing UI error class so ScreenGate / PermissionDenied need no change. */
function classify(err: ApiError): Error {
  const x = err as ApiError & { memberId?: string; scope?: string }
  if (err.status === 403 && err.code === 'PERMISSION_DENIED' && x.scope) return new AccessDeniedError(fromApiMember(x.memberId), x.scope as AccessScope)
  return err
}
let selfId: string | null = null
export const memberIds = {
  setSelf(id: string | null) { selfId = id },
  toApi: (m: MemberId) => (m === 'self' ? 'me' : m),
  toUi: (id: string): MemberId => (id === selfId ? 'self' : id),
}
const fromApiMember = (id?: string): MemberId => (id ? memberIds.toUi(id) : 'self')

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined
  const text = await res.text()
  if (!text) return undefined
  try { return JSON.parse(text) } catch { return undefined }
}

async function send(method: string, path: string, opts: Opts): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Requested-With': 'puso' }
  if (accessToken && !opts.anonymous) headers.Authorization = `Bearer ${accessToken}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey
  const qs = opts.query ? Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&') : ''
  try {
    return await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ''}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), credentials: 'include', signal: opts.signal, keepalive: opts.keepalive })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new NetworkError()
  }
}

/**
 * One refresh at a time per tab (shared promise) and per browser (Web Lock). A tab that waited for the lock first checks whether another tab already
 * delivered a newer token over the channel: using the old refresh cookie again would look like theft and revoke the session (§3.1).
 */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshing) return refreshing
  const seen = tokenVersion
  const run = async (): Promise<string | null> => {
    if (tokenVersion !== seen && accessToken) return accessToken // another tab refreshed while we waited
    const res = await send('POST', REFRESH_PATH, { anonymous: true, keepalive: true })
    const body = await parse(res)
    if (res.status === 401) { endSessionLocally(true); return null }
    if (!res.ok) throw classify(problemOf(res, body))
    const t = (body as { accessToken: string }).accessToken
    accessToken = t; tokenVersion++
    channel?.postMessage({ type: 'token', token: t })
    return t
  }
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  const p: Promise<string | null> = locks ? (locks.request('puso-refresh', run) as unknown as Promise<string | null>) : run()
  const shared = p.finally(() => { refreshing = null })
  refreshing = shared
  return shared
}

export interface Opts {
  query?: Record<string, string | number | boolean | undefined | null>
  body?: unknown
  /** Sent as Idempotency-Key: makes a POST safe to replay after a token refresh. */
  idempotencyKey?: string
  anonymous?: boolean
  /** Refresh only: lets the browser finish the request (and store the rotated cookie) even if the page unloads mid-flight — BD-80. */
  keepalive?: boolean
  signal?: AbortSignal
}

export async function request<T>(method: string, path: string, opts: Opts = {}): Promise<T> {
  let res = await send(method, path, opts)
  if (res.status === 401 && !opts.anonymous && path !== REFRESH_PATH) {
    const body = await parse(res.clone())
    const code = (body as { code?: string } | undefined)?.code
    if (code === 'SESSION_REVOKED') { endSessionLocally(true); throw problemOf(res, body) }
    if (code === 'UNAUTHENTICATED' || code === undefined) {
      const token = await refreshAccessToken()
      if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.')
      // Replay only what is safe to replay: idempotent verbs, or a POST that carries an Idempotency-Key.
      if (!SAFE_RETRY.has(method) && !opts.idempotencyKey) throw new ApiError(409, 'RETRY_REQUIRED', 'Phiên vừa được làm mới. Hãy thử lại thao tác.')
      res = await send(method, path, opts)
    }
  }
  const body = await parse(res)
  if (!res.ok) {
    const err = problemOf(res, body)
    if (err.status === 401 && err.code === 'SESSION_REVOKED') endSessionLocally(true)
    throw classify(err)
  }
  return body as T
}

export const api = {
  get: <T>(path: string, query?: Opts['query'], signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown, o: Omit<Opts, 'body'> = {}) => request<T>('POST', path, { ...o, body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  del: <T = void>(path: string) => request<T>('DELETE', path),
  /** A POST that is safe to replay (carries a fresh Idempotency-Key). */
  postKeyed: <T>(path: string, body?: unknown) => request<T>('POST', path, { body, idempotencyKey: crypto.randomUUID() }),
}
