// Runs a Prisma CLI command with DATABASE_URL replaced by MIGRATION_DATABASE_URL so
// migrations use the DDL role (puso_migrator) and the app keeps the DML-only role.
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')

const envFile = path.join(__dirname, '..', '.env')
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)
const url = process.env.MIGRATION_DATABASE_URL
if (!url) {
  console.error('MIGRATION_DATABASE_URL is not set')
  process.exit(1)
}
const bin = path.join(__dirname, '..', 'node_modules', 'prisma', 'build', 'index.js')
const res = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
})
process.exit(res.status ?? 1)
