// Forward-only migration policy (docs/backend/MIGRATION_POLICY.md): a migration that exists in the
// base revision must not be edited, renamed or deleted — defects are fixed with a NEW migration.
// Usage: node scripts/check-migrations-immutable.js [baseRef]   (default: HEAD; CI passes the PR base)
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const base = process.argv[2] || 'HEAD'
const dir = 'backend/prisma/migrations'
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })

const committed = git('ls-tree', '-r', '--name-only', base, '--', dir).split('\n').filter((f) => f.endsWith('migration.sql'))
const problems = []
for (const file of committed) {
  const abs = path.join(repo, file)
  if (!fs.existsSync(abs)) {
    problems.push(`deleted or renamed: ${file}`)
    continue
  }
  const before = git('show', `${base}:${file}`).replace(/\r\n/g, '\n')
  const now = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
  if (before !== now) problems.push(`modified: ${file}`)
}
if (problems.length > 0) {
  console.error(`Committed migrations must never change (fix forward with a new migration):\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`migrations immutable: ${committed.length} committed migrations unchanged since ${base}`)
