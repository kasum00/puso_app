// Fails when the migrated database and prisma/schema.prisma disagree (BD-05 workflow).
// Objects Prisma cannot model (CHECK, partial indexes, functions, partitions) are not reported by
// `migrate diff`, so any output other than an empty migration is real drift.
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const res = spawnSync(process.execPath, [path.join(__dirname, 'prisma-as-migrator.js'), 'migrate', 'diff',
  '--from-schema-datasource', 'prisma/schema.prisma', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
  { encoding: 'utf8', cwd: path.join(__dirname, '..') })
const out = (res.stdout || '').trim()
if (res.status !== 0) { console.error(res.stderr); process.exit(res.status ?? 1) }
if (out !== '-- This is an empty migration.') { console.error('Schema drift detected:\n' + out); process.exit(1) }
console.log('No drift between migrations and prisma/schema.prisma')
