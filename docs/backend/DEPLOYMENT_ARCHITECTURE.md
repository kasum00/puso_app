# DEPLOYMENT ARCHITECTURE (Phase 16)

> Thiết kế. **Không** tạo tài nguyên cloud, không chọn nhà cung cấp trả phí trong phase này. Môi trường dev chạy hoàn toàn cục bộ bằng Docker Compose. Lựa chọn hosting staging/prod là quyết định mở (BD-15) phụ thuộc kết quả pháp lý về lưu trữ dữ liệu (SECURITY §10 L2).

## 1. Môi trường

| | Dev (local) | Staging | Production |
|---|---|---|---|
| Mục đích | Phát triển, test tích hợp | Kiểm thử E2E, diễn tập khôi phục, demo | Người dùng thật |
| Hạ tầng | Docker Compose trên máy dev | Giống prod, quy mô nhỏ | Managed PostgreSQL + Redis + object storage + container runtime (chưa chọn) |
| Dữ liệu | Seed giả (script), không dữ liệu thật | Seed giả + số điện thoại thử nghiệm | Thật |
| SMS | Ghi mã ra log | Nhà cung cấp, danh sách số cho phép | Nhà cung cấp |
| LLM | Tắt (`AI_UNAVAILABLE`) hoặc stub | Nhà cung cấp, dữ liệu giả | Nhà cung cấp đã thẩm định pháp lý |
| Bí mật | `.env` cục bộ (không commit) | Secret manager | Secret manager + xoay khóa |
| Truy cập DB | Dev tự do | Hạn chế nhóm | Không truy cập cá nhân; break-glass có audit |

## 2. Thành phần runtime

| Container | Image | Vai trò | Health check |
|---|---|---|---|
| `api` | `node:22-alpine` multi-stage, user không phải root | NestJS HTTP `/api/v1` | `GET /healthz` (sống), `GET /readyz` (DB + Redis) |
| `worker` | cùng image, lệnh `node dist/worker.js` | BullMQ: outbox relay, rollup, baseline, notifications, file scan, dose-missed, retention | heartbeat Redis + `/healthz` cổng riêng |
| `postgres` | `postgres:16` | DB chính | `pg_isready` |
| `redis` | `redis:7` (AOF) | Hàng đợi, rate limit, revoked sid | `redis-cli ping` |
| `minio` | `minio/minio` (dev/staging) | Object storage S3-compatible | `/minio/health/live` |
| `clamav` | `clamav/clamav` | Quét tệp tải lên | `clamdscan --ping` |
| `mailpit`/`sms-sink` | (dev) | Bắt thông báo gửi đi | — |
| `ai-risk` | Python 3.12 FastAPI (**dài hạn**, chưa có trong MVP) | Risk engine | `/health` |

Phiên bản image ghim theo digest trong Compose/CI.

## 3. Docker Compose (dev) — phác thảo

```yaml
# docker-compose.yml (Phase 18 sẽ tạo file thật)
services:
  postgres:
    image: postgres:16
    environment: { POSTGRES_DB: puso, POSTGRES_USER: puso_dev, POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set in .env} }
    ports: ["127.0.0.1:5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck: { test: ["CMD", "pg_isready", "-U", "puso_dev"], interval: 5s }
  redis:
    image: redis:7
    command: ["redis-server", "--appendonly", "yes"]
    ports: ["127.0.0.1:6379:6379"]
  minio:
    image: minio/minio
    command: server /data --console-address :9001
    environment: { MINIO_ROOT_USER: ${MINIO_ROOT_USER:?}, MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?} }
    ports: ["127.0.0.1:9000:9000", "127.0.0.1:9001:9001"]
  clamav:
    image: clamav/clamav
  api:
    build: { context: ./backend, target: runtime }
    env_file: ./backend/.env
    depends_on: { postgres: { condition: service_healthy }, redis: { condition: service_started } }
    ports: ["127.0.0.1:3000:3000"]
  worker:
    build: { context: ./backend, target: runtime }
    command: ["node", "dist/worker.js"]
    env_file: ./backend/.env
    depends_on: [postgres, redis, minio, clamav]
volumes: { pgdata: {} }
```

Cổng chỉ bind `127.0.0.1`. Không có mật khẩu mặc định trong file — `${VAR:?}` buộc phải đặt trong `.env`.

## 4. Biến môi trường (tên, không có giá trị bí mật)

| Biến | Ghi chú |
|---|---|
| `NODE_ENV` | development / staging / production |
| `APP_ORIGIN` | Origin frontend cho CORS |
| `DATABASE_URL` | Role `puso_app` (DML, không DDL) |
| `MIGRATION_DATABASE_URL` | Role `puso_migrator`, chỉ dùng trong job migrate |
| `REDIS_URL` | |
| `S3_ENDPOINT`, `S3_BUCKET_RECORDS`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | |
| `JWT_SIGNING_KEYS` | JWK set (Ed25519) có `kid`; khóa hiện hành ký, khóa cũ xác minh |
| `JWT_ACCESS_TTL_SECONDS` | Mặc định 600 |
| `REFRESH_TTL_DAYS` | Mặc định 30 |
| `OTP_PEPPER`, `LOG_HASH_PEPPER` | |
| `SMS_PROVIDER`, `SMS_API_KEY` | `log` ở dev |
| `LLM_PROVIDER`, `LLM_API_KEY` | `disabled` mặc định |
| `CLAMAV_HOST` | |
| `RISK_ENGINE_URL` | Trống ở MVP → `not_available` |
| `LOG_LEVEL` | |

`.env.example` được commit với giá trị giả; cấu hình được validate bằng zod khi khởi động (thiếu → thoát mã lỗi).

## 5. Database migration
- Prisma Migrate + file SQL thô cho partition/CHECK/trigger/partial index (BD-05).
- CI: `prisma migrate diff` để phát hiện lệch schema; test migration trên DB trống **và** trên bản sao dữ liệu staging.
- Deploy: job `migrate deploy` chạy **trước** khi rollout `api`/`worker`; migration phải tương thích ngược (expand → migrate → contract) để rollback ứng dụng không cần rollback DB.
- Partition: job worker tạo trước partition 3 tháng tới; job retention gỡ partition hết hạn.

## 6. Bảo mật triển khai
- TLS kết thúc ở load balancer/reverse proxy; HSTS; chỉ TLS 1.2+.
- Header: `Content-Security-Policy` cho frontend, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (geolocation chỉ self).
- CORS: chỉ `APP_ORIGIN`.
- Mạng: DB/Redis/MinIO trong mạng riêng, không public IP.
- Container chạy user không phải root, filesystem read-only, giới hạn tài nguyên.
- Image scan (Trivy) trong CI.

## 7. Logging, monitoring, cảnh báo vận hành
| Hạng mục | Thiết kế |
|---|---|
| Log | pino JSON → stdout; `requestId`, `userId` dạng hash, route, status, latency; **redaction** theo SECURITY §5; giữ 30 ngày |
| Metrics | Prometheus format (`/metrics` nội bộ): latency p50/p95/p99 theo route, tỉ lệ 4xx/5xx, độ dài hàng đợi BullMQ, độ trễ rollup, số lô ingest, số 403 |
| Tracing | OpenTelemetry (mở rộng) |
| Cảnh báo | API 5xx > 1 % trong 5 phút; p95 > 1 s; hàng đợi notifications tồn > 1 000 hoặc tuổi job > 2 phút (SOS!); worker không heartbeat 60 s; refresh reuse; DB disk > 80 % |
| Dashboard | Grafana hoặc dịch vụ tương đương (chưa chọn) |
| Uptime | Kiểm tra ngoài `/healthz` mỗi phút |

## 8. Sao lưu
Theo SECURITY_ARCHITECTURE §8: PITR (RPO ≤ 15 phút, RTO ≤ 4 h mục tiêu), giữ 35 ngày + bản tháng 12 tháng, mã hóa, khác tài khoản; diễn tập khôi phục hằng quý trên staging.

## 9. CI/CD (GitHub Actions)

| Workflow | Bước |
|---|---|
| `backend-ci` (PR) | install (npm ci) → lint → typecheck → unit test (Jest) → spin Postgres/Redis service containers → migrate → integration test (Supertest) → authorization matrix test → OpenAPI diff so với `docs/backend/openapi.yaml` → `npm audit --audit-level=high` (báo cáo, **không** `--force`) → gitleaks → build image → Trivy |
| `frontend-ci` (có sẵn) | giữ nguyên |
| `deploy-staging` (merge main) | build + push image (registry chưa chọn) → migrate → rollout → smoke test → E2E |
| `deploy-prod` (tag, phê duyệt thủ công) | như staging + backup trước migrate + rollout từng phần |

## 10. Deployment Diagram

```mermaid
flowchart TB
  subgraph Client
    PWA[PUSO web app / PWA<br/>CDN static]
    NAT[App native - tương lai]
  end
  subgraph Edge
    LB[Load balancer / reverse proxy<br/>TLS, HSTS, WAF cơ bản]
  end
  subgraph AppNet[Mạng ứng dụng]
    API1[api container x N]
    WK[worker container x M]
    AIR[ai-risk FastAPI<br/>dài hạn]
  end
  subgraph DataNet[Mạng dữ liệu riêng]
    PG[(PostgreSQL 16<br/>PITR, partition)]
    RD[(Redis 7)]
    S3[(Object storage<br/>private bucket, SSE)]
    AV[ClamAV]
  end
  subgraph External[Dịch vụ ngoài - EXT]
    SMS[SMS provider]
    PUSH[Push FCM/APNs]
    LLM[LLM provider]
  end
  PWA --> LB
  NAT --> LB
  LB --> API1
  API1 --> PG
  API1 --> RD
  API1 --> S3
  WK --> PG
  WK --> RD
  WK --> S3
  WK --> AV
  WK --> SMS
  WK --> PUSH
  API1 --> LLM
  API1 -.-> AIR
  PG -.WAL/backup.-> BK[(Backup storage<br/>tài khoản riêng)]
```

## 11. Quy mô ban đầu (ước lượng để định cỡ, không phải cam kết)
- 10 000 người dùng, 30 % đeo thiết bị, ~1 số đo/phút/chỉ số liên tục cho 4 chỉ số → ~17 triệu dòng/tháng: PostgreSQL partition đủ (ngưỡng xem xét TimescaleDB: HEALTH_DATA_ARCHITECTURE §8).
- 2 instance `api` (1 vCPU/1 GB), 1–2 `worker`, PostgreSQL 2 vCPU/8 GB. Điều chỉnh theo đo đạc tải ở Phase 30.

## Phase 25 — object storage và antivirus (dev/test; chưa có staging/production)
- **docker-compose (dev/test):** thêm `minio` (image Chainguard ghim digest; `minio/minio` không còn pull được) và `clamav` (clamd, volume `clamdb`, healthcheck). Chỉ dev/test; staging/production cần dịch vụ S3-compatible do chủ dự án chọn (chưa có).
- **Biến môi trường mới (tên, không có giá trị bí mật):** `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET_RECORDS`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (không đặt `S3_ENDPOINT` ⇒ tính năng tệp tắt, trả 503 trung thực), `CLAMAV_HOST`, `CLAMAV_PORT`, `FILE_*` (TTL upload/tải, cửa sổ hoàn tất, thử lại quét, lease, upload bỏ dở, hạn mức upload chưa xong), `MEDICATION_*` (cửa sổ missed/xác nhận sớm/ngày sinh liều/nhắc), `EMERGENCY_READ_WINDOW_HOURS`, `NOTIFICATION_RETENTION_DAYS`, `EMERGENCY_LOCATION_RETENTION_DAYS`, `PURGE_NOTIFICATIONS_ENABLED`, `PURGE_EMERGENCY_LOCATIONS_ENABLED` (mặc định `false`).
- **CI:** job tích hợp cần service MinIO + ClamAV (chưa thêm vào workflow; **CI GitHub chưa chạy**). Worker cần truy cập cả storage và clamd.
- **Sao lưu:** PostgreSQL **và** bucket phải sao lưu/khôi phục cùng nhau; kiểm chứng PITR thật thuộc Phase 31. clamd cần ~1 GB RAM; chữ ký tự cập nhật qua `freshclam` ⇒ cần giám sát tuổi chữ ký.

## Phase 26 — cấu hình và CI
- Biến mới: `CATALOG_FIXTURE_MODE` (mặc định `false`; **bị từ chối** ở staging/production), `REPORT_SHARE_BASE_URL` (tùy chọn; mặc định `/api/v1`).
- CI (`backend-ci.yml`) nay khởi chạy MinIO và ClamAV (cùng digest với `docker-compose.yml`) trước `npm run test:int` để các suite tệp chạy trên dịch vụ thật. **Workflow này CHƯA được chạy trên runner GitHub** (repo chưa push) — chưa có bằng chứng CI xanh.

## Phase 27 — cấu hình AI
`LLM_PROVIDER` (`none` mặc định; `test_deterministic` bị từ chối ở staging/production), `LLM_TIMEOUT_MS` (20000), `AI_EXTERNAL_TRANSMISSION_APPROVED` (false), `PURGE_AI_CONVERSATIONS_ENABLED` (**false** — tắt tới khi chính sách lưu giữ được duyệt). Không cần khóa API hay dịch vụ trả phí.

## Phase 28 — cấu hình risk engine
`RISK_ENGINE_PROVIDER` (`none` mặc định ⇒ `not_available`; `fastapi`), `RISK_ENGINE_URL` (mạng riêng), `RISK_ENGINE_TOKEN` (≥ 16 ký tự, secret), `RISK_ENGINE_TIMEOUT_MS` (5000). Khung `risk-engine/` (Dockerfile) chỉ cho dev/staging; chưa có model nên **không triển khai ở production**. Không cần dịch vụ trả phí.

## Phase 31 — vận hành cục bộ
Cảnh báo vận hành (worker `/internal/ops-status`), sao lưu/khôi phục (`npm run ops:backup|verify|restore`), xác thực env (`ops:validate-env`), runbook trong `runbooks/`, checklist `RELEASE_READINESS.md`, bàn giao `HANDOVER.md`. Chỉ cục bộ; hosting/IaC/secret manager/PITR/pager chưa có (BD-15).
