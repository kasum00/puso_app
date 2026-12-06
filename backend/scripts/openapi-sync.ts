/**
 * Writes the request-body components of docs/backend/openapi.yaml from the zod schemas (the single
 * source of truth for request validation). Everything else in the file is hand-maintained and kept
 * byte-for-byte. Run: `npm run openapi:sync`; `npm test` fails while the file is out of date.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseDocument } from 'yaml'
import { OPENAPI_REQUEST_BODIES, openApiSchemaOf } from '../src/contract/request-bodies'

export const OPENAPI_FILE = path.join(__dirname, '..', '..', 'docs', 'backend', 'openapi.yaml')
export const YAML_FORMAT = { lineWidth: 0, indentSeq: false } as const

const doc = parseDocument(fs.readFileSync(OPENAPI_FILE, 'utf8'))
for (const [name, schema] of Object.entries(OPENAPI_REQUEST_BODIES)) {
  doc.setIn(['components', 'schemas', name], doc.createNode(openApiSchemaOf(schema)))
}
fs.writeFileSync(OPENAPI_FILE, doc.toString(YAML_FORMAT))
console.log(`openapi:sync — ${Object.keys(OPENAPI_REQUEST_BODIES).length} request schemas written`)
