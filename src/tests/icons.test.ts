/** Font icon đã được rút gọn (scripts/fonts/subset_icons.py). Test này bắt lỗi khi thêm icon mới mà quên tạo lại font. */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'tests' ? [] : walk(p)) : /\.tsx?$/.test(f) ? [p] : [] })
describe('font icon rút gọn', () => {
  it('mọi tên icon dùng trong mã đều có trong font', () => {
    const kept = new Set(readFileSync('src/assets/fonts/icons-used.txt', 'utf8').split(/\r?\n/).filter(Boolean))
    const used = new Set<string>()
    for (const f of walk('src')) {
      const t = readFileSync(f, 'utf8')
      for (const m of t.matchAll(/\b(?:name|icon|trailingIcon)=["']([a-z0-9_]+)["']/g)) used.add(m[1])
      for (const m of t.matchAll(/\bicon:\s*['"]([a-z0-9_]+)['"]/g)) used.add(m[1])
      for (const m of t.matchAll(/<Icon name=\{[^}]*?\?\s*'([a-z0-9_]+)'\s*:\s*'([a-z0-9_]+)'/g)) { used.add(m[1]); used.add(m[2]) }
    }
    const missing = [...used].filter((n) => !kept.has(n))
    expect(missing, 'Chạy: npm run icons:subset').toEqual([])
    expect(used.size).toBeGreaterThan(50)
  })
})
