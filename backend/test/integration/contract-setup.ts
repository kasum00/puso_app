import { violations } from '../support/contract'

// Any HTTP exchange that does not match docs/backend/openapi.yaml fails the test that made it.
afterEach(() => {
  const found = violations.splice(0)
  if (found.length > 0) throw new Error(`OpenAPI contract violations:\n  - ${[...new Set(found)].join('\n  - ')}`)
})
