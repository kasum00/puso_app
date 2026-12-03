# PUSO Backend

NestJS modular monolith with two processes (`api`, `worker`), PostgreSQL 16 and Redis/BullMQ.
Design documents: [`../docs/backend/`](../docs/backend/) (start with `SYSTEM_ARCHITECTURE.md`).

**Status: Phase 18 — Foundation.** This is the platform layer only: config, errors, validation, logging,
pagination, idempotency, outbox, worker, health checks, migrations and CI. **No business endpoints
exist yet** (authentication arrives in Phase 19). The frontend still runs entirely on its mock services.

## Requirements
- Node.js ≥ 22 (developed on 24), npm ≥ 10
- Docker Desktop (Postgres 16 + Redis 7 via compose)

## Quick start
```bash
cd backend
cp .env.example .env          # then replace every change-me-* value with a random string
docker compose up -d postgres redis
npm ci
npx prisma generate
npm run db:migrate            # runs as puso_migrator (DDL role)
npm run start:dev             # API on http://localhost:3000  (GET /healthz, GET /readyz)
npm run start:dev:worker      # outbox relay + background jobs (liveness on 127.0.0.1:3001/healthz)
```
Postgres listens on `127.0.0.1:55432` so it does not clash with a locally installed PostgreSQL.

## Scripts
| Script | What it does |
|---|---|
| `npm run lint` / `typecheck` | ESLint (incl. module-boundary rule) / `tsc --noEmit` |
| `npm test` | Unit tests (no infrastructure needed) |
| `npm run test:int` | Integration tests against the compose Postgres/Redis, in a separate `puso_test` database and Redis DB 15 |
| `npm run db:migrate` / `db:status` | Apply / inspect migrations as `puso_migrator` |
| `npm run db:drift` | Fails if `prisma/schema.prisma` and the migrated database disagree |
| `npm run build` | Compile to `dist/` |

## Layout
```
src/
  main.ts, bootstrap.ts      API process (global prefix /api/v1; /healthz and /readyz outside it)
  worker.ts, worker/         worker process: outbox relay, event router, maintenance jobs
  config/env.ts              zod-validated environment (fails fast, never prints values)
  common/                    shared kernel: errors (RFC 9457), validation, pagination, logging,
                             idempotency, outbox, auth principal, clock
  infra/                     Prisma, Redis, queue names
  modules/                   feature modules (only `health` for now)
prisma/
  schema.prisma              Prisma models
  migrations/                hand-written SQL (CHECKs, partial indexes, partition helper, grants)
docker/postgres/init/        creates puso_migrator / puso_app / puso_readonly roles
```

## Conventions every module must follow
- **Identity** comes only from `req.principal` (set from the verified access token from Phase 19). Use `@CurrentPrincipal()`. Never read user ids or roles from body/query.
- **Validation**: `new ZodValidationPipe(schema.strict())` on every body/query; unknown fields are rejected.
- **Errors**: throw `AppError(code)` with a code from `common/errors/error-codes.ts`. A unit test keeps it identical to `docs/backend/API_DESIGN.md` §5.
- **Side-effecting creates**: add `@Idempotent()`; the `Idempotency-Key` header becomes mandatory.
- **Events**: `OutboxService.add(tx, '<module>.<entity>.<verb>', { ...ids })` inside the same transaction as the change. Payloads may carry ids/codes/timestamps only — health values are rejected.
- **Lists**: keyset pagination with `PageQuerySchema` + `toPage()`.
- **Imports across modules** only through the other module's `index.ts` (enforced by ESLint).
- **Migrations**: write SQL by hand in `prisma/migrations/<timestamp>_<name>/migration.sql`, add explicit `GRANT`s for `puso_app`, update `schema.prisma`, run `db:migrate` + `db:drift`.
- **Logs**: never log bodies, health values, tokens or phone numbers; redaction paths live in `common/logging/logger.ts`.

## Not done yet (by design)
- No authentication or business endpoints (Phase 19+).
- Consent purposes are seeded as **drafts** (version 0) — approved legal text is an external dependency.
- `npm audit` reports 4 high advisories in Prisma 6's CLI config dependencies; the fix is Prisma 7 (major). Tracked as BD-21, not auto-fixed.
- MinIO/ClamAV are defined in compose (`--profile files`) but unused until Phase 25.
