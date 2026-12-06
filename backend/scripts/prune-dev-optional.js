// Removes packages that package-lock.json marks `devOptional` from a production node_modules.
// npm keeps them after `npm prune --omit=dev` because they are also reachable as OPTIONAL peer
// dependencies (prisma and typescript are optional peers of @prisma/client). Nothing at runtime
// needs them: the generated client lives in node_modules/.prisma. Used by the Dockerfile only.
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
let removed = 0
for (const [key, meta] of Object.entries(lock.packages)) {
  if (!key.startsWith('node_modules/') || meta.devOptional !== true) continue
  const dir = path.join(root, key)
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true })
    removed++
  }
}
console.log(`prune-dev-optional: removed ${removed} packages`)
