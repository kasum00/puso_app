// Runs the integration suite against a freshly recreated puso_test (see test/integration/global-setup.ts). Extra args go to Jest.
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const jest = path.join(__dirname, '..', 'node_modules', 'jest', 'bin', 'jest.js')
const r = spawnSync(process.execPath, [jest, '--selectProjects', 'integration', '--runInBand', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, TEST_DB_FRESH: '1' } })
process.exit(r.status ?? 1)
