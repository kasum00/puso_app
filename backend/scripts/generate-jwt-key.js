#!/usr/bin/env node
// Prints a new Ed25519 signing key as a JWK set for JWT_SIGNING_KEYS.
// Rotation: put the new key FIRST (it signs), keep the old key after it until every access
// token signed with it has expired (ACCESS_TOKEN_TTL_SECONDS), then remove it.
// Usage: node scripts/generate-jwt-key.js            -> {"keys":[<new>]}
//        node scripts/generate-jwt-key.js '<json>'   -> {"keys":[<new>, ...existing]}
const { generateKeyPairSync, randomBytes } = require('node:crypto')

const { privateKey } = generateKeyPairSync('ed25519')
const jwk = privateKey.export({ format: 'jwk' })
const key = { kty: 'OKP', crv: 'Ed25519', kid: `k${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex')}`, x: jwk.x, d: jwk.d }
const existing = process.argv[2] ? JSON.parse(process.argv[2]).keys : []
process.stdout.write(`${JSON.stringify({ keys: [key, ...existing] })}\n`)
