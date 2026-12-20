import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessDeniedError } from '@/services/access/policy'
import { ApiError, NetworkError, api, memberIds, request, session } from '@/services/http/client'
import { FeatureUnavailableError, NotConnectedError, buildHttpServices, resetHttpState, timeLabel, toE164 } from '@/services/http'
import { mockServices } from '@/services/mocks'

type Handler = (req: { method: string; path: string; headers: Record<string, string>; body: unknown }) => { status: number; body?: unknown; headers?: Record<string, string> } | Promise<{ status: number; body?: unknown; headers?: Record<string, string> }>
let calls: { method: string; path: string; auth?: string; key?: string }[]
const serve = (h: Handler) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const headers = (init.headers ?? {}) as Record<string, string>
    const path = String(url).replace(/^\/api\/v1/, '')
    calls.push({ method: String(init.method), path, auth: headers.Authorization, key: headers['Idempotency-Key'] })
    const r = await h({ method: String(init.method), path, headers, body: init.body ? JSON.parse(String(init.body)) : undefined })
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } })
  }))
}
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) => ({ status, body: { status, code, title: code, ...extra }, headers: { 'content-type': 'application/problem+json' } })
let ended = 0
beforeEach(() => { calls = []; ended = 0; session.setToken('T1'); session.onEnd(() => { ended++ }); resetHttpState() })
afterEach(() => { vi.unstubAllGlobals() })

describe('apiClient: errors', () => {
  it('maps RFC 9457 problems to ApiError with code and Retry-After; sends the CSRF header and the Bearer token', async () => {
    serve(() => problem(423, 'ACCOUNT_LOCKED', { detail: 'Khóa tạm thời' }) as never)
    const e = await api.get('/x').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError); expect(e).toMatchObject({ status: 423, code: 'ACCOUNT_LOCKED', message: 'Khóa tạm thời' })
    serve(() => ({ status: 429, body: { code: 'RATE_LIMITED' }, headers: { 'retry-after': '30' } }))
    expect(await api.get('/x').catch((x: unknown) => x)).toMatchObject({ code: 'RATE_LIMITED', extras: { retryAfter: 30 } })
    const seen: Record<string, string>[] = []
    serve((r) => { seen.push(r.headers); return { status: 200, body: {} } })
    await api.get('/x'); expect(seen[0]).toMatchObject({ 'X-Requested-With': 'puso', Authorization: 'Bearer T1' })
  })

  it('keeps the existing AccessDeniedError class for PERMISSION_DENIED, with the UI member id', async () => {
    memberIds.setSelf('11111111-1111-4111-8111-111111111111')
    serve(() => problem(403, 'PERMISSION_DENIED', { memberId: '22222222-2222-4222-8222-222222222222', scope: 'vitals' }) as never)
    const e = await api.get('/members/x/vitals/latest').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(AccessDeniedError); expect(e).toMatchObject({ scope: 'vitals', memberId: '22222222-2222-4222-8222-222222222222' })
  })

  it('a network failure is a NetworkError — never mock data', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))))
    expect(await api.get('/x').catch((x: unknown) => x)).toBeInstanceOf(NetworkError)
    const svc = buildHttpServices(mockServices, ['notification'])
    await expect(svc.notification.list()).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('apiClient: refresh rotation', () => {
  it('single-flight: concurrent 401s share ONE refresh and each request is replayed once with the new token', async () => {
    let refreshes = 0
    serve(async (r) => {
      if (r.path === '/auth/refresh') { refreshes++; await new Promise((x) => setTimeout(x, 20)); return { status: 200, body: { accessToken: 'T2', tokenType: 'Bearer', expiresIn: 900 } } }
      return r.headers.Authorization === 'Bearer T2' ? { status: 200, body: { ok: r.path } } : (problem(401, 'UNAUTHENTICATED') as never)
    })
    const res = await Promise.all(['/a', '/b', '/c', '/d', '/e'].map((p) => api.get<{ ok: string }>(p)))
    expect(res.map((x) => x.ok)).toEqual(['/a', '/b', '/c', '/d', '/e'])
    expect(refreshes).toBe(1)
    expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
    expect(calls.filter((c) => c.path === '/a')).toHaveLength(2) // first try + one replay, never more
  })

  it('replays only what is safe: GET/PUT/DELETE or a POST with an Idempotency-Key; a bare POST is reported, not re-sent', async () => {
    serve((r) => (r.path === '/auth/refresh' ? { status: 200, body: { accessToken: 'T2' } } : r.headers.Authorization === 'Bearer T2' ? { status: 201, body: { id: 1 } } : (problem(401, 'UNAUTHENTICATED') as never)))
    const e = await request('POST', '/things', { body: {} }).catch((x: unknown) => x)
    expect(e).toMatchObject({ code: 'RETRY_REQUIRED' }); expect(calls.filter((c) => c.path === '/things')).toHaveLength(1)
    session.setToken('T1'); calls = []
    await expect(api.postKeyed('/things', {})).resolves.toEqual({ id: 1 })
    expect(calls.filter((c) => c.path === '/things')).toHaveLength(2); expect(calls.find((c) => c.path === '/things')?.key).toBeTruthy()
  })

  it('SESSION_REVOKED ends the session at once and is never refreshed', async () => {
    serve(() => problem(401, 'SESSION_REVOKED') as never)
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'SESSION_REVOKED' })
    expect(ended).toBe(1); expect(session.hasToken()).toBe(false)
    expect(calls.some((c) => c.path === '/auth/refresh')).toBe(false)
  })

  it('a refresh the server refuses (401) ends the session locally; a 403 on refresh is a configuration error, not a logout', async () => {
    serve((r) => (r.path === '/auth/refresh' ? (problem(401, 'UNAUTHENTICATED') as never) : (problem(401, 'UNAUTHENTICATED') as never)))
    await expect(api.get('/x')).rejects.toMatchObject({ status: 401 }); expect(ended).toBe(1)
    session.setToken('T1'); ended = 0
    serve((r) => (r.path === '/auth/refresh' ? (problem(403, 'FORBIDDEN') as never) : (problem(401, 'UNAUTHENTICATED') as never)))
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'FORBIDDEN' }); expect(ended).toBe(0)
  })

  it('cross-tab: a token delivered by another tab is used without refreshing; a logout elsewhere logs this tab out', async () => {
    serve((r) => ({ status: 200, body: { auth: r.headers.Authorization } }))
    const other = new BroadcastChannel('puso-auth')
    other.postMessage({ type: 'token', token: 'T9' }); await new Promise((x) => setTimeout(x, 30))
    expect(await api.get('/x')).toEqual({ auth: 'Bearer T9' })
    other.postMessage({ type: 'logout' }); await new Promise((x) => setTimeout(x, 30))
    expect(ended).toBe(1); expect(session.hasToken()).toBe(false); other.close()
  })
})

describe('httpServices adapters', () => {
  it('login normalises the phone to E.164 and keeps the token in memory only', async () => {
    expect(toE164('0912 345 678')).toBe('+84912345678'); expect(toE164('+84912345678')).toBe('+84912345678')
    serve((r) => ({ status: 200, body: { accessToken: 'TX', tokenType: 'Bearer', expiresIn: 900, user: { id: 'u1', fullName: 'Nguyễn Minh Anh', phone: String((r.body as { login: string }).login) } } }))
    const svc = buildHttpServices(mockServices, ['auth'])
    const r = await svc.auth.login('0912345678', 'a-long-enough-pass')
    expect((calls[0] as { path: string }).path).toBe('/auth/login'); expect(r.user.phone).toBe('+84912345678'); expect(r.user.shortName).toBe('Anh')
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })

  it('risk: not_available / insufficient_data / consent_required are shown as such — never as a level', async () => {
    const svc = buildHttpServices(mockServices, ['risk'])
    for (const status of ['not_available', 'insufficient_data', 'consent_required', 'withheld_low_confidence'] as const) {
      serve(() => ({ status: 200, body: { memberId: 'm', status, category: null, missingData: ['heart_rate'], factors: [], disclaimer: 'Tham khảo' } }))
      const r = await svc.risk.get('self')
      expect(r).toMatchObject({ status, level: 'insufficient' }); expect(r.summary).toContain('Tham khảo')
    }
    serve(() => ({ status: 200, body: { memberId: 'm', status: 'available', category: 'moderate', computedAt: new Date().toISOString(), dataCompleteness: 0.9, factors: [{ code: 'f', label: 'Yếu tố', kind: 'risk' }], disclaimer: 'D' } }))
    expect(await svc.risk.get('self')).toMatchObject({ status: 'available', level: 'moderate', completeness: 0.9 })
  })

  it('AI: AI_UNAVAILABLE reaches the UI as a coded error; an unavailable insight is a FeatureUnavailableError', async () => {
    const svc = buildHttpServices(mockServices, ['ai'])
    serve((r) => (r.path === '/ai/conversations' ? { status: 201, body: { id: 'c1' } } : (problem(503, 'AI_UNAVAILABLE') as never)))
    await expect(svc.ai.ask('xin chào')).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 })
    serve(() => ({ status: 200, body: { status: 'not_available', text: null } }))
    await expect(svc.ai.getInsight('self')).rejects.toBeInstanceOf(FeatureUnavailableError)
  })

  it('SOS: the timeline never claims a rescue; contact acknowledgement is worded as such', async () => {
    const svc = buildHttpServices(mockServices, ['emergency'])
    const at = new Date().toISOString()
    serve(() => ({ status: 200, body: { id: 'e1', status: 'active', dispatchStatus: 'not_supported', timeline: [{ at, type: 'activated' }, { at, type: 'contact_acknowledged' }, { at, type: 'dispatch_not_supported' }] } }))
    const e = await svc.emergency.getEvent()
    expect(e).toMatchObject({ state: 'active', simulated: false }); const text = e.timeline.map((t) => t.text).join(' | ')
    expect(text).toContain('Người liên hệ xác nhận đã nhận thông báo'); expect(text).toContain('115'); expect(text).not.toMatch(/cứu hộ đang|đã gọi cấp cứu|đang đến/i)
    serve(() => problem(404, 'NOT_FOUND') as never)
    expect((await svc.emergency.getEvent()).state).toBe('idle')
  })

  it('medications: skipped doses are not shown as taken; unconfirmed ≠ taken', async () => {
    const svc = buildHttpServices(mockServices, ['medication'])
    serve(() => ({ status: 200, body: { items: [{ id: 'd1', medicationId: 'm', scheduledAt: new Date().toISOString(), status: 'scheduled' }, { id: 'd2', medicationId: 'm', scheduledAt: new Date().toISOString(), status: 'skipped' }, { id: 'd3', medicationId: 'm', scheduledAt: new Date().toISOString(), status: 'taken' }] } }))
    expect((await svc.medication.logs('self')).map((d) => d.status)).toEqual(['pending', 'missed', 'taken'])
    serve((r) => ({ status: 200, body: r.body }))
    await svc.medication.setDose('d1', 'taken'); expect(calls.at(-1)).toMatchObject({ method: 'PATCH', path: '/dose-events/d1' })
  })

  it('a connected group never falls back to the mock: unsupported operations throw NotConnectedError', async () => {
    const svc = buildHttpServices(mockServices, ['family'])
    await expect(svc.family.listTasks()).rejects.toBeInstanceOf(NotConnectedError) // the legacy mock-only operation; care requests now have real operations (Phase 35)
    expect(svc.device).toBe(mockServices.device) // groups not requested stay on the (labelled) mock
  })

  it('Phase 36: goals and reminders hit the real routes (member goals, own reminders), keyed POSTs, and progress stays as the server computed it (null ≠ 0)', async () => {
    const goal = { id: 'g1', memberId: 'u1', pillar: 'activity', measure: 'steps_total', direction: 'at_least', target: 5000, period: 'day', status: 'active', dueDate: null, periodStart: '2026-12-10', periodEnd: '2026-12-10', progress: { value: null, state: 'no_data', fraction: null, source: 'self_report' } }
    const rem = { id: 'r1', pillar: 'sleep', localTime: '21:30', weekdays: [1, 2], timeZone: 'Asia/Ho_Chi_Minh', enabled: true, nextDueAt: null }
    serve(({ method, path }) => {
      if (path.startsWith('/members/me/lifestyle/goals') && method === 'GET') return { status: 200, body: { items: [goal] } }
      if (path === '/members/me/lifestyle/goals' && method === 'POST') return { status: 201, body: goal }
      if (path === '/lifestyle/goals/g1') return { status: 200, body: { ...goal, status: 'achieved', progress: { value: null, state: 'not_tracked', fraction: null, source: 'self_report' } } }
      if (path === '/lifestyle/reminders' && method === 'GET') return { status: 200, body: { items: [rem] } }
      if (path === '/lifestyle/reminders' && method === 'POST') return { status: 201, body: rem }
      if (path === '/lifestyle/reminders/r1' && method === 'PATCH') return { status: 200, body: { ...rem, enabled: false } }
      return { status: 204 }
    })
    const svc = buildHttpServices(mockServices, ['lifestyle'])
    expect((await svc.lifestyle.listGoals('self', 'activity'))[0]).toMatchObject({ id: 'g1', progress: { value: null, state: 'no_data', fraction: null } })
    await svc.lifestyle.addGoal({ pillar: 'activity', measure: 'steps_total', direction: 'at_least', target: 5000, period: 'day' })
    expect(await svc.lifestyle.updateGoal('g1', { status: 'achieved' })).toMatchObject({ status: 'achieved', progress: { state: 'not_tracked' } })
    expect((await svc.lifestyle.listReminders())[0]).toMatchObject({ id: 'r1', localTime: '21:30', weekdays: [1, 2] })
    await svc.lifestyle.addReminder({ pillar: 'sleep', localTime: '21:30', weekdays: [1, 2] })
    expect(await svc.lifestyle.updateReminder('r1', { enabled: false })).toMatchObject({ enabled: false })
    await svc.lifestyle.deleteReminder('r1')
    expect(calls.filter((c) => c.method === 'POST').every((c) => !!c.key)).toBe(true)
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/lifestyle/reminders/r1')).toBe(true)
  })

  it('Phase 37: lifestyle report asks for the opt-in sections only; own → personal, a relative → family+memberIds; a link snapshot holds ONLY the non-private section', async () => {
    const sec = (code: string) => ({ code, title: code, memberId: 'u1', scope: code, data: { available: true, source: 'self_report', pillars: [{ pillar: 'sleep', status: 'no_data', daysWithData: 0, daysInPeriod: 30, sources: [] }], goals: [] } })
    const seen: { path: string; body?: unknown }[] = []
    serve(({ method, path, body }) => {
      seen.push({ path, body })
      if (path.startsWith('/reports/personal') || path.startsWith('/reports/family')) return { status: 200, body: { id: 'x', kind: 'personal', generatedAt: '2026-12-10T00:00:00Z', period: { from: '2026-11-11', to: '2026-12-10' }, sections: [sec('lifestyle')], excluded: [{ memberId: 'u1', scope: 'lifestyle_sensitive' }] } }
      if (path === '/reports' && method === 'POST') return { status: 201, body: { id: 'snap', kind: 'personal', generatedAt: 'x', period: { from: 'a', to: 'b' }, sections: [], excluded: [] } }
      return { status: 201, body: { url: 'https://x/reports/shared/T' } }
    })
    const svc = buildHttpServices(mockServices, ['report'])
    const r = await svc.report.lifestyle('self')
    expect(r.groups).toHaveLength(1); expect(r.groups[0]?.pillars[0]).toMatchObject({ pillar: 'sleep', status: 'no_data', daysWithData: 0 }); expect(r.excluded).toEqual(['lifestyle_sensitive'])
    expect(seen[0]?.path).toMatch(/^\/reports\/personal\?.*sections=lifestyle%2Clifestyle_sensitive/)
    await svc.report.lifestyle('father' as never)
    expect(seen[1]?.path).toMatch(/^\/reports\/family\?.*memberIds=/)
    expect(await svc.report.shareLifestyle(7)).toEqual({ url: 'https://x/reports/shared/T' })
    expect(seen.find((x) => x.path === '/reports')?.body).toMatchObject({ kind: 'personal', sections: ['lifestyle'] })
  })

  it('timeLabel uses the viewer time zone', () => {
    const now = new Date('2026-12-07T10:00:00Z')
    expect(timeLabel('2026-12-07T09:30:00Z', now)).toMatch(/^Hôm nay, /); expect(timeLabel('2026-12-01T09:30:00Z', now)).not.toMatch(/Hôm nay/)
  })
})
