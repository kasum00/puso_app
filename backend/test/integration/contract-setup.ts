import { violations } from '../support/contract'

// Jest only honours `testTimeout` from the ROOT config, so the 30 s declared on the integration project in jest.config.js was silently ignored (5 s default;
// confirmed with a probe spec, Phase 29.1). Apply the declared value where the runner does read it. This restores the intended limit; it raises nothing.
jest.setTimeout(30_000)

// Any HTTP exchange that does not match docs/backend/openapi.yaml fails the test that made it.
afterEach(() => {
  const found = violations.splice(0)
  if (found.length > 0) throw new Error(`OpenAPI contract violations:\n  - ${[...new Set(found)].join('\n  - ')}`)
})
