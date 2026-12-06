import { RequestMethod } from '@nestjs/common'
import { METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants'
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum'
import { MetadataScanner, ModulesContainer } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { IS_PUBLIC } from '../../src/common/auth/public.decorator'
import { ZodValidationPipe } from '../../src/common/validation/zod.pipe'
import { OPENAPI_REQUEST_BODIES } from '../../src/contract/request-bodies'
import { API_PREFIX, contract } from '../support/contract'
import { FixtureController, startTestApp } from './helpers'

/**
 * Route-level contract (BD-27, Phase 19.1 hardening): the routes Nest actually serves are compared
 * with openapi.yaml in both directions, and each route's authentication and body validation is
 * checked against its spec entry.
 */
interface Route {
  method: string
  path: string
  isPublic: boolean
  bodyPipes: unknown[][]
  name: string
}

let app: NestExpressApplication
let routes: Route[]

beforeAll(async () => {
  app = await startTestApp()
  const scanner = new MetadataScanner()
  routes = []
  for (const mod of app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const ctrl = wrapper.metatype as (new (...a: unknown[]) => unknown) | null
      if (!ctrl || ctrl === FixtureController) continue
      const base = String(Reflect.getMetadata(PATH_METADATA, ctrl) ?? '')
      for (const name of scanner.getAllMethodNames(ctrl.prototype)) {
        const handler = (ctrl.prototype as Record<string, unknown>)[name] as object
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined
        if (sub === undefined) continue
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number] as string
        const joined = `/${[base, sub].map((s) => s.replace(/^\/|\/$/g, '')).filter(Boolean).join('/')}`.replace(/:(\w+)/g, '{$1}')
        const probe = joined === '/healthz' || joined === '/readyz'
        const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, ctrl, name) ?? {}) as Record<string, { pipes?: unknown[] }>
        const bodyPipes = Object.entries(args).filter(([k]) => Number(k.split(':')[0]) === RouteParamtypes.BODY).map(([, v]) => v.pipes ?? [])
        const isPublic = Reflect.getMetadata(IS_PUBLIC, handler) === true || Reflect.getMetadata(IS_PUBLIC, ctrl) === true
        routes.push({ method, path: probe ? joined : `${API_PREFIX}${joined}`, isPublic, bodyPipes, name: `${ctrl.name}.${name}` })
      }
    }
  }
})
afterAll(async () => {
  await app.close()
})

const key = (method: string, path: string) => `${method.toUpperCase()} ${path}`

describe('served routes ↔ openapi.yaml', () => {
  it('finds the implemented routes', () => {
    expect(routes.length).toBeGreaterThanOrEqual(16)
  })

  it('every served route is in the spec and marked x-implemented', () => {
    const spec = new Set(contract().implemented.map((o) => key(o.method, o.servedPath)))
    expect(routes.map((r) => key(r.method, r.path)).filter((k) => !spec.has(k))).toEqual([])
  })

  it('every x-implemented operation is actually served', () => {
    const served = new Set(routes.map((r) => key(r.method, r.path)))
    expect(contract().implemented.map((o) => key(o.method, o.servedPath)).filter((k) => !served.has(k))).toEqual([])
  })

  it('public routes are exactly the operations the spec marks unauthenticated (security: [] or refresh cookie)', () => {
    for (const r of routes) {
      const op = contract().implemented.find((o) => key(o.method, o.servedPath) === key(r.method, r.path))
      const security = (op?.op.security ?? contract().spec.security) as Record<string, unknown>[]
      const specPublic = security.length === 0 || security.every((s) => Object.keys(s).every((k) => k === 'refreshCookie'))
      expect({ route: r.name, public: r.isPublic }).toEqual({ route: r.name, public: specPublic })
    }
  })

  it('every body-bearing route validates its body with the zod schema the spec documents; others take no body', () => {
    for (const r of routes) {
      const op = contract().implemented.find((o) => key(o.method, o.servedPath) === key(r.method, r.path))
      const ref: string | undefined = op?.op.requestBody?.content?.['application/json']?.schema?.$ref
      if (!ref) {
        expect({ route: r.name, bodies: r.bodyPipes.length }).toEqual({ route: r.name, bodies: 0 })
        continue
      }
      expect({ route: r.name, bodies: r.bodyPipes.length }).toEqual({ route: r.name, bodies: 1 })
      const pipe = (r.bodyPipes[0] ?? []).find((p) => p instanceof ZodValidationPipe) as { schema?: unknown } | undefined
      expect({ route: r.name, validated: pipe !== undefined }).toEqual({ route: r.name, validated: true })
      expect(pipe?.schema).toBe(OPENAPI_REQUEST_BODIES[ref.split('/').pop() as string])
    }
  })
})
