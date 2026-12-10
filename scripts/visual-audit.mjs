/**
 * Visual & responsive audit (Phase 12) — có checkpoint, tiếp tục được, timeout từng bước.
 *
 *   node scripts/visual-audit.mjs [--stitch <thư mục Stitch>] [--out docs/visual] [--full <dir>] [--base http://127.0.0.1:4173]
 *                                 [--only 04,05] [--jobs base,320x568,...,stitch] [--fresh] [--workers 3]
 *
 * Yêu cầu: bản build đang chạy (`npm run build && npx vite preview --port 4173`).
 * Công việc (job):
 *   base       390×844: ảnh viewport + full page + đo bố cục
 *   WxH        đo bố cục ở kích thước khác (320×568 … 1440×900)
 *   xl320/xl390 đo ở cỡ chữ "Rất lớn" (+ ảnh cho màn chủ chốt)
 *   stitch     ảnh màn Stitch tương ứng (cần mạng: mã Stitch dùng Tailwind CDN + Google Fonts)
 * Mỗi màn hoàn thành được ghi ngay vào <out>/progress.jsonl → chạy lại sẽ bỏ qua phần đã xong.
 * Lỗi của một màn được ghi lại và không chặn các màn khác. Kết quả gộp: <out>/report.json.
 */
import { chromium } from '@playwright/test'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('--base', 'http://127.0.0.1:4173'); const OUT = resolve(arg('--out', 'docs/visual')); const STITCH = arg('--stitch', '')
const FULL = resolve(arg('--full', join(OUT, 'full'))); const ONLY = arg('--only', ''); const WORKERS = Number(arg('--workers', '3'))
const PROGRESS = join(OUT, 'progress.jsonl')
if (process.argv.includes('--fresh') && existsSync(PROGRESS)) rmSync(PROGRESS)
for (const d of [OUT, join(OUT, 'app'), join(OUT, 'stitch'), FULL]) mkdirSync(d, { recursive: true })

const reg = readFileSync('src/app/router/screens.ts', 'utf8')
const screens = [...reg.matchAll(/S\('(\w+)', '([^']*)', '([^']*)', '(\w+)', '([^']+)'/g)].map((m) => ({ id: m[1], name: m[2], stitch: m[3], path: m[5] }))
  // Phase 38: screens outside the 75-screen registry (EXTRA_SCREENS, e.g. Lifestyle L1…L7) — included only when named with --only (they have no Stitch counterpart).
  .concat([...reg.matchAll(/X\('(\w+)', '([^']*)', '([^']+)', '(\w+)'\)/g)].map((m) => ({ id: m[1], name: m[2], stitch: '', path: m[3] })).filter((x) => ONLY.split(',').includes(x.id)))
  .filter((s) => !ONLY || ONLY.split(',').includes(s.id))
const PARAMS = { pillar: 'activity', alertId: 'al-bp-father', memberId: 'father', providerId: 'hosp-ydp', doctorId: 'doc-nam', appointmentId: 'apt-father-cardio', recordId: 'rec-lab-1018' }
const fill = (p) => p.replace(/:(\w+)/g, (_, k) => PARAMS[k])
const SIZES = { '320x568': [320, 568], '360x800': [360, 800], '375x812': [375, 812], '412x915': [412, 915], '430x932': [430, 932], '768x1024': [768, 1024], '1440x900': [1440, 900] }
const ALL_JOBS = ['base', ...Object.keys(SIZES), 'xl320', 'xl390', 'simple390', 'hc390', ...(STITCH ? ['stitch'] : [])]
const JOBS = arg('--jobs', '') ? arg('--jobs', '').split(',') : ALL_JOBS
const XL_SHOTS = new Set(['04', '05', '06', '12', '13', '71'])

// Checkpoint: { job|id → record }
const done = new Map()
if (existsSync(PROGRESS)) for (const l of readFileSync(PROGRESS, 'utf8').split('\n').filter(Boolean)) { try { const r = JSON.parse(l); done.set(`${r.job}|${r.id}`, r) } catch { /* dòng hỏng do bị ngắt giữa chừng */ } }
const save = (r) => { done.set(`${r.job}|${r.id}`, r); appendFileSync(PROGRESS, JSON.stringify(r) + '\n') }
const t0 = Date.now(); const ts = () => new Date().toTimeString().slice(0, 8)
const total = JOBS.length * screens.length; let processed = [...done.keys()].filter((k) => JOBS.includes(k.split('|')[0])).length
const log = (m) => { const el = (Date.now() - t0) / 1000; console.log(`[${ts()}] ${processed}/${total} +${el.toFixed(0)}s ${m}`) }

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms}ms: ${what}`)), ms))])
const exe = process.env.PW_CHROME ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p))
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] })

/** Đo lỗi bố cục trong trang (chạy trong trình duyệt). */
const measure = () => {
  const W = document.documentElement.clientWidth; const issues = []
  if (document.documentElement.scrollWidth > W + 1) issues.push({ kind: 'h-overflow', detail: `scrollWidth ${document.documentElement.scrollWidth} > ${W}` })
  const nav = document.querySelector('nav[aria-label="Điều hướng chính"]')
  const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${(el.textContent ?? '').trim().slice(0, 40)}"`
  for (const el of document.querySelectorAll('#main *')) {
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[aria-hidden="true"]')) continue
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue
    if (r.right > W + 1 && cs.position !== 'fixed') issues.push({ kind: 'off-viewport', detail: `${desc(el)} right=${Math.round(r.right)}` })
    if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.overflow === 'hidden') && cs.textOverflow !== 'ellipsis' && !el.classList.contains('material-symbols-outlined')) issues.push({ kind: 'clipped-text', detail: desc(el) })
  }
  const main = document.querySelector('#main'); if (nav && main) {
    const last = [...main.querySelectorAll('a,button,input,select,textarea')].filter((e) => e.getBoundingClientRect().height > 0).pop()
    if (last) { const b = last.getBoundingClientRect().bottom + window.scrollY; const docH = document.documentElement.scrollHeight; const navH = nav.getBoundingClientRect().height
      if (b > docH - navH + 1) issues.push({ kind: 'under-nav', detail: desc(last) }) }
  }
  const dedup = new Map(); for (const i of issues) dedup.set(i.kind + i.detail, i)
  return [...dedup.values()].slice(0, 12)
}

async function appPage(size, scale, flags = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
  ctx.setDefaultTimeout(15000); ctx.setDefaultNavigationTimeout(15000)
  await ctx.addInitScript((s) => { try { localStorage.setItem('puso-ui-v1', JSON.stringify({ state: { activeMemberId: 'self', textScale: s.scale, highContrast: !!s.flags.highContrast, reducedMotion: true, simpleMode: !!s.flags.simpleMode, voiceGuidance: false }, version: 2 })) } catch { /* */ } }, { scale, flags })
  const page = await ctx.newPage(); const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 200)))
  const login = async () => {
    await page.goto(BASE + '/login'); await page.locator('input[type=password]').fill('abcdef')
    await page.getByRole('button', { name: 'Đăng nhập' }).click(); await page.waitForURL(/\/home$/)
  }
  await login()
  return { ctx, page, errors, login }
}
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(450) }

async function runAppJob(job) {
  const todo = screens.filter((s) => !done.has(`${job}|${s.id}`)); if (!todo.length) return
  const xl = job.startsWith('xl'); const flags = job === 'simple390' ? { simpleMode: true } : job === 'hc390' ? { highContrast: true } : {}; const size = ['base', 'simple390', 'hc390'].includes(job) ? [390, 844] : xl ? (job === 'xl320' ? [320, 568] : [390, 844]) : SIZES[job]
  let env = await appPage(size, xl ? 'xlarge' : 'normal', flags)
  for (const s of todo) {
    const st = Date.now(); env.errors.length = 0; const url = fill(s.path)
    try {
      await withTimeout((async () => {
        await env.page.goto(BASE + url); await settle(env.page)
        if (env.page.url().endsWith('/welcome')) { await env.login(); await env.page.goto(BASE + url); await settle(env.page) } // phiên bị mất (vd. màn đăng xuất)
        const rec = { job, id: s.id, ok: true, url, finalUrl: env.page.url().replace(BASE, ''), issues: await env.page.evaluate(measure), errors: [...env.errors] }
        if (job === 'base') {
          await env.page.screenshot({ path: join(OUT, 'app', `${s.id}.jpg`), type: 'jpeg', quality: 70, timeout: 15000 })
          await env.page.screenshot({ path: join(FULL, `${s.id}-full.jpg`), type: 'jpeg', quality: 60, fullPage: true, timeout: 20000 })
          rec.pageHeight = await env.page.evaluate(() => document.documentElement.scrollHeight)
          rec.pending = (await env.page.getByText('Màn hình đang được triển khai').count()) > 0
        }
        if (xl && XL_SHOTS.has(s.id)) await env.page.screenshot({ path: join(OUT, 'app', `${s.id}-${job}.jpg`), type: 'jpeg', quality: 70, timeout: 15000 })
        rec.ms = Date.now() - st; processed++; save(rec); log(`${job} ${s.id} ${url} ${rec.ms}ms issues=${rec.issues.length} errors=${rec.errors.length}`)
      })(), 45000, `${job} ${s.id}`)
    } catch (e) {
      processed++; save({ job, id: s.id, ok: false, url, error: String(e.message ?? e).slice(0, 300), ms: Date.now() - st }); log(`${job} ${s.id} FAILED ${e.message}`)
      await env.ctx.close().catch(() => {}); env = await appPage(size, xl ? 'xlarge' : 'normal', flags) // trang có thể đang treo → tạo context mới
    }
  }
  await env.ctx.close().catch(() => {})
}

async function runStitchJob() {
  const todo = screens.filter((s) => !done.has(`stitch|${s.id}`)); if (!todo.length) return
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }); const page = await ctx.newPage()
  for (const s of todo) {
    const st = Date.now(); const f = join(STITCH, s.stitch, 'code.html')
    if (!existsSync(f)) { processed++; save({ job: 'stitch', id: s.id, ok: false, error: 'stitch file not found' }); log(`stitch ${s.id} MISSING`); continue }
    try {
      await withTimeout((async () => {
        await page.goto(pathToFileURL(f).href, { waitUntil: 'load', timeout: 20000 }).catch(() => {})
        await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(500)
        await page.screenshot({ path: join(OUT, 'stitch', `${s.id}.jpg`), type: 'jpeg', quality: 70, timeout: 15000 })
        const h = await page.evaluate(() => document.documentElement.scrollHeight)
        processed++; save({ job: 'stitch', id: s.id, ok: true, stitch: s.stitch, stitchHeight: h, ms: Date.now() - st }); log(`stitch ${s.id} ${Date.now() - st}ms`)
      })(), 45000, `stitch ${s.id}`)
    } catch (e) { processed++; save({ job: 'stitch', id: s.id, ok: false, error: String(e.message).slice(0, 300) }); log(`stitch ${s.id} FAILED ${e.message}`) }
  }
  await ctx.close().catch(() => {})
}

log(`start: ${JOBS.join(',')} • ${screens.length} screens • ${processed} already done (checkpoint)`)
const queue = [...JOBS]
await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
  while (queue.length) { const j = queue.shift(); if (j === 'stitch') await runStitchJob(); else await runAppJob(j) }
}))
await browser.close()

// Gộp kết quả từ checkpoint
const report = { generatedAt: new Date().toISOString(), base: BASE, screens: {} }
const all = readFileSync(PROGRESS, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
const reg2 = Object.fromEntries([...reg.matchAll(/S\('(\w+)', '([^']*)', '([^']*)', '(\w+)', '([^']+)'/g)].map((m) => [m[1], { id: m[1], name: m[2], stitch: m[3], route: m[5] }]))
for (const r of all) {
  const s = (report.screens[r.id] ??= { ...reg2[r.id], viewports: {}, errors: [], failures: [] })
  if (!r.ok) { s.failures.push(`${r.job}: ${r.error}`); continue }
  if (r.job === 'stitch') { s.stitchHeight = r.stitchHeight; continue }
  const key = r.job === 'base' ? '390x844' : r.job === 'xl320' ? '320x568@xlarge' : r.job === 'xl390' ? '390x844@xlarge' : r.job
  s.viewports[key] = r.issues; for (const e of r.errors) s.errors.push(`[${key}] ${e}`)
  if (r.job === 'base') { s.pageHeight = r.pageHeight; s.pending = r.pending; s.finalUrl = r.finalUrl }
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
const S = Object.values(report.screens)
log(`DONE • screens ${S.length} • failures ${S.reduce((n, s) => n + s.failures.length, 0)} • with console errors ${S.filter((s) => s.errors.length).length} • with layout issues ${S.filter((s) => Object.values(s.viewports).some((v) => v.length)).length}`)
