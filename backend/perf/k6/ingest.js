// Phase 30 ingest load (FIXTURE mode only: no real device identity exists — Phase 23 deferred). 100 records/batch, one VU per seeded user.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Rate } from 'k6/metrics'
const cfg = JSON.parse(open(__ENV.USERS || '/work/users.json'))
const BASE = (__ENV.BASE || 'http://host.docker.internal:3120') + '/api/v1'
const limited = new Rate('rate_limited_429'); const failed = new Rate('failed_non429')
export const options = { scenarios: { ingest: { executor: 'constant-vus', vus: Number(__ENV.VUS || 20), duration: __ENV.DUR || '60s' } }, summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'], thresholds: { failed_non429: ['rate<0.01'] } }
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16) })
export default function () {
  const u = cfg.users[(__VU - 1) % cfg.users.length]; const now = Date.now(); const recs = []
  for (let i = 0; i < 100; i++) recs.push({ clientRecordId: uuid().slice(0, 16), metric: 'heart_rate', measuredAt: new Date(now - (i + 1) * 60000).toISOString(), value: 60 + (i % 30) })
  const r = http.post(BASE + '/ingest/batches', JSON.stringify({ batchId: uuid(), deviceId: uuid(), records: recs }), { headers: { Authorization: 'Bearer ' + u.token, 'Content-Type': 'application/json' } })
  limited.add(r.status === 429); failed.add(r.status >= 400 && r.status !== 429); check(r, { ok: (x) => x.status < 300 || x.status === 429 }); sleep(Number(__ENV.THINK || 0.5))
}
export function handleSummary(d) { return { stdout: JSON.stringify({ vus: Number(__ENV.VUS || 20), reqs: d.metrics.http_reqs.values, dur_ms: d.metrics.http_req_duration.values, failed_non429: d.metrics.failed_non429.values.rate, rate_limited_429: d.metrics.rate_limited_429.values.rate }, null, 1) } }
