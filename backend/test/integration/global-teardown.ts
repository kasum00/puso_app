import fs from 'node:fs'
type GlobalConfig = { testNamePattern?: string; onlyChanged?: boolean; testPathPatterns?: { patterns?: string[] } }
import { contract } from '../support/contract'

/**
 * End-of-run contract coverage (BD-27): every operation marked `x-implemented: true` in
 * openapi.yaml must have been exercised with at least one validated 2xx exchange. Enforced only on
 * full runs (no path/name filter), where every integration suite has executed.
 */
export default async function globalTeardown(globalConfig: GlobalConfig): Promise<void> {
  const file = process.env.CONTRACT_COVERAGE_FILE
  if (!file) return
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []
  fs.rmSync(file, { force: true })
  const filtered = Boolean(globalConfig.testNamePattern) || (globalConfig.testPathPatterns?.patterns?.length ?? 0) > 0 || globalConfig.onlyChanged === true
  if (filtered) return
  const seen = new Map<string, Set<number>>()
  for (const l of lines) {
    const [id, status] = l.split(' ')
    if (!id || !status) continue
    if (!seen.has(id)) seen.set(id, new Set())
    seen.get(id)?.add(Number(status))
  }
  const missing = contract().implemented.filter((o) => ![...(seen.get(o.id) ?? [])].some((s) => s >= 200 && s < 300))
  const report = contract().implemented.map((o) => `${o.id}: ${[...(seen.get(o.id) ?? [])].sort().join(',') || '-'}`)
  fs.writeFileSync(`${file}.report`, report.join('\n') + '\n')
  if (missing.length > 0) throw new Error(`OpenAPI contract coverage: no validated 2xx exchange for ${missing.map((o) => `${o.method} ${o.servedPath}`).join(', ')}`)
}
