# PUSO Backend

NestJS modular monolith with two processes (`api`, `worker`), PostgreSQL 16 and Redis/BullMQ.
Design documents: [`../docs/backend/`](../docs/backend/) (start with `SYSTEM_ARCHITECTURE.md`).

**Status: Phase 22 — Health data core: partitioned measurements, manual entry, batch-ingestion interface (fixture mode only — no device connectivity), rollups, latest/series/baselines (local, remote CI not run). Built on Phase 21 — access control and family sharing.** See `docs/backend/PHASE_22_REPORT.md`, `HEALTH_DATA_ARCHITECTURE.md` §11 and `ACCESS_CONTROL.md`; the image still carries 17 unfixed HIGH/CRITICAL OS findings (production blocker). Platform layer
(Phase 18), authentication and hardening (19/19.1), plus `PATCH /me`, health profile and self-reported medical
history, an append-only consent ledger, `GET /me/access-log` and an account deletion *request* (records the
request and ends access; nothing is erased yet). Phase 21 adds family sharing and `/members/{id}/*` reads; Phase 22 adds `/members/{id}/measurements|vitals|baselines` and manual entry (owner only). Device ingestion is **not** connected to any device (Phase 23). The frontend still
runs entirely on its mock services. Phase list and status: [`../docs/backend/PHASE_REGISTRY.md`](../docs/backend/PHASE_REGISTRY.md).

## Requirements
- Node.js ≥ 22 (developed on 24), npm ≥ 10
- Docker Desktop (Postgres 16 + Redis 7 via compose). On Windows, Docker Desktop does not always start
  after a reboot: start it first, wait until `docker info` succeeds, then `docker compose up -d postgres redis`.
- `pg_dump`/`pg_restore` are **not** needed on the host: the migration tests run them inside the compose
  Postgres container (CI installs `postgresql-client-16` instead).

## Quick start
```bash
cd backend
cp .env.example .env          # then replace every change-me-* value with a random string
node scripts/generate-jwt-key.js   # paste into JWT_SIGNING_KEYS; also set OTP_PEPPER / LOG_HASH_PEPPER
docker compose up -d postgres redis
npm ci
npx prisma generate
npm run db:migrate            # runs as puso_migrator (DDL role)
npm run start:dev             # API on http://localhost:3000  (GET /healthz, GET /readyz)
npm run start:dev:worker      # SMS delivery, outbox relay, background jobs (liveness on 127.0.0.1:3001/healthz)
```
Postgres listens on `127.0.0.1:55432` so it does not clash with a locally installed PostgreSQL.
**Run the worker too**: SMS (including OTP codes in development) is sent by the worker, not the API.

## Scripts
| Script | What it does |
|---|---|
| `npm run lint` / `typecheck` | ESLint (incl. module-boundary rule) / `tsc --noEmit` |
| `npm test` | Unit tests (no infrastructure needed) |
| `npm run test:int` | Integration tests against the compose Postgres/Redis (`puso_test` database, Redis DB 15, own BullMQ prefix), run in band. Every HTTP exchange is validated against `openapi.yaml`; a full run also requires a validated 2xx for every implemented operation. Filter with `--testPathPatterns` |
| `npm run openapi:sync` | Rewrites the request-body components of `openapi.yaml` from the zod schemas (unit test fails until you do) |
| `npm run db:immutable [ref]` | Fails if a migration committed at `ref` (default `HEAD`) was modified or deleted (MIGRATION_POLICY.md) |
| `npm run db:migrate` / `db:status` | Apply / inspect migrations as `puso_migrator` |
| `npm run db:drift` | Fails if `prisma/schema.prisma` and the migrated database disagree |
| `npm run build` | Compile to `dist/` |
| `docker build --target runtime .` | API/worker image (production deps only, no Prisma CLI). `--target migrate` → image that runs `migrate deploy` |

## Layout
```
src/
  main.ts, bootstrap.ts      API process (global prefix /api/v1; /healthz and /readyz outside it)
  worker.ts, worker/         worker process: outbox relay, event router, maintenance jobs
  config/env.ts              zod-validated environment (fails fast, never prints values)
  common/                    shared kernel: errors (RFC 9457), validation, pagination, logging,
                             idempotency, outbox, auth principal, clock
  infra/                     Prisma, Redis, queue names, SMS (dispatcher + delivery worker)
  contract/                  zod → OpenAPI request-body mapping (contract tests)
  modules/                   feature modules: health, auth (+ AccountAccessService), users (GET /me)
prisma/
  schema.prisma              Prisma models
  migrations/                hand-written SQL (CHECKs, partial indexes, partition helper, grants)
docker/postgres/init/        creates puso_migrator / puso_app / puso_readonly roles
```

## Conventions every module must follow
- **Identity** comes only from `req.principal`, set by the global `AuthGuard` from a verified, non-revoked access token. Use `@CurrentPrincipal()`. Never read user ids or roles from body/query. Routes are authenticated by default; `@Public()` opts out and must match an API_DESIGN "public" row.
- **Audit**: `AuditService.record({...}, tx)` for security-relevant actions; details hold ids/codes only.
- **Rate limits**: `RateLimiter.consume(rule, subject)` with pseudonymous subjects (HMACs or ids, never raw phone/IP).
- **Validation**: `new ZodValidationPipe(schema.strict())` on every body/query; unknown fields are rejected. Body schemas are exported (e.g. `AUTH_REQUEST_BODIES`) and registered in `src/contract/request-bodies.ts`; then `npm run openapi:sync`.
- **API contract**: every new route needs an operation in `docs/backend/openapi.yaml` with `x-implemented: true`, all statuses it can return, and an integration test that reaches a 2xx (BD-27).
- **Errors**: throw `AppError(code)` with a code from `common/errors/error-codes.ts`. A unit test keeps it identical to `docs/backend/API_DESIGN.md` §5.
- **Side-effecting creates**: add `@Idempotent()`; the `Idempotency-Key` header becomes mandatory.
- **Events**: `OutboxService.add(tx, '<module>.<entity>.<verb>', { ...ids })` inside the same transaction as the change. Payloads may carry ids/codes/timestamps only — health values are rejected.
- **Lists**: keyset pagination with `PageQuerySchema` + `toPage()`.
- **Imports across modules** only through the other module's `index.ts` (enforced by ESLint).
- **Migrations**: forward-only — never edit a committed migration ([MIGRATION_POLICY.md](../docs/backend/MIGRATION_POLICY.md)). Write SQL by hand in `prisma/migrations/<timestamp>_<name>/migration.sql`, add explicit `GRANT`s for `puso_app`, update `schema.prisma`, run `db:migrate` + `db:drift`; the migration tests cover empty-DB, upgrade-with-data and backup/restore.
- **Account access**: suspend/delete/revoke through `AccountAccessService` (exported by the auth module) — never update `users.status` or `auth_sessions` directly.
- **Logs**: never log bodies, health values, tokens or phone numbers; redaction paths live in `common/logging/logger.ts`.

## Development SMS
No SMS provider is integrated. The API queues a job (`sms-delivery`, sealed code, no phone number); the
**worker** sends it through `SMS_PROVIDER=log` (the only option), which delivers nothing: in `development` it prints
`[DEV ONLY — NOT DELIVERED] … OTP (register) = 123456` to the **worker** log and records `dev_logged`; in `test`
codes are captured in memory. `staging`/`production` refuse to start until a real provider exists.
`SMS_MAX_ATTEMPTS` / `SMS_RETRY_BACKOFF_MS` tune retries; `QUEUE_PREFIX` separates BullMQ key spaces.
JWT key rotation: [`docs/backend/runbooks/jwt-key-rotation.md`](../docs/backend/runbooks/jwt-key-rotation.md).

## Not done yet (by design)
- Business endpoints beyond auth (Phase 20+). No real SMS provider; no public JWKS endpoint.
- Consent purposes are seeded as **drafts** (version 0) — approved legal text is an external dependency.
- Production dependencies: `npm audit --omit=dev` is clean (Prisma's `effect`/`deepmerge-ts` pinned via `overrides`, BD-21). Dev-only tooling (Jest → glob/minimatch) still has moderate advisories; reported, not suppressed.
- Full account deletion workflow; care tasks/nudges and write access on behalf of family (BD-11); provider-side readers (Phase 26+).
- MinIO/ClamAV are defined in compose (`--profile files`) but unused until Phase 25.
