// Phase 30 read-path load. Every virtual user owns one seeded synthetic user (tokens from users.json), so the per-user limit (300/min) is NOT bypassed.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Trend, Rate, Counter } from 'k6/metrics'
const cfg = JSON.parse(open(__ENV.USERS || '/work/users.json'))
const BASE = (__ENV.BASE || 'http://host.docker.internal:3120') + '/api/v1'
const ENDPOINTS = [
  ['me', '/me'], ['latest', '/members/me/vitals/latest'], ['series_hour_7d', '/members/me/vitals/heart_rate/series?resolution=hour&from=' + encodeURIComponent(new Date(Date.now() - 7 * 864e5).toISOString())],
  ['series_day_14d', '/members/me/vitals/heart_rate/series?resolution=day&from=' + encodeURIComponent(new Date(Date.now() - 13 * 864e5).toISOString())],
  ['baselines', '/members/me/baselines'], ['measurements', '/members/me/measurements?limit=50'], ['consents', '/me/consents'], ['notifications', '/notifications'], ['alerts', '/alerts'],
]
const trends = Object.fromEntries(ENDPOINTS.map(([n]) => [n, new Trend('dur_' + n, true)]))
const okCount = new Counter('ok_2xx'); const limitedCount = new Counter('limited_429_count'); const limited = new Rate('rate_limited_429'); const failed = new Rate('failed_non429')
const VUS = Number(__ENV.VUS || 50), DUR = __ENV.DUR || '60s'
export const options = {
  scenarios: { reads: { executor: 'constant-vus', vus: VUS, duration: DUR } },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds: { http_req_duration: ['p(95)<300'], failed_non429: ['rate<0.01'] },
}
export default function () {
  const u = cfg.users[(__VU - 1) % cfg.users.length]; const h = { headers: { Authorization: 'Bearer ' + u.token } }
  const [name, path] = ENDPOINTS[Math.floor(Math.random() * ENDPOINTS.length)]
  const r = http.get(BASE + path, h)
  trends[name].add(r.timings.duration); limited.add(r.status === 429); if (r.status < 300) okCount.add(1); if (r.status === 429) limitedCount.add(1); failed.add(r.status >= 400 && r.status !== 429)
  check(r, { ok: (x) => x.status === 200 || x.status === 429 })
  sleep(Number(__ENV.THINK || 0.3))
}
export function handleSummary(d) { return { stdout: JSON.stringify({ vus: VUS, dur: DUR, reqs: d.metrics.http_reqs.values, dur_ms: d.metrics.http_req_duration.values, failed_non429: d.metrics.failed_non429.values.rate, ok_2xx: d.metrics.ok_2xx ? d.metrics.ok_2xx.values.count : 0, limited_429: d.metrics.limited_429_count ? d.metrics.limited_429_count.values.count : 0, success_rps: (d.metrics.ok_2xx ? d.metrics.ok_2xx.values.count : 0) / (d.state.testRunDurationMs / 1000), rate_limited_429: d.metrics.rate_limited_429.values.rate, per_endpoint: Object.fromEntries(ENDPOINTS.map(([n]) => [n, d.metrics['dur_' + n] ? d.metrics['dur_' + n].values : null])) }, null, 1) } }
