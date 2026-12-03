# PUSO — SYSTEM ARCHITECTURE (Phase 16)

> Trạng thái: **thiết kế, chưa triển khai**. Frontend tham chiếu: commit `ee7f3eb` (Frontend V2 RC).
> Tài liệu nguồn đã đọc: toàn bộ `src/` (types, service interfaces, mock services, seed, stores, router, policy), `docs/*.md`, và `PUSO APP UX_UI.docx` (bản trích xuất văn bản, 1.829 dòng). Không có tài liệu kỹ thuật phần cứng PUSO Watch, không có đặc tả lâm sàng, không có hợp đồng đối tác (bệnh viện/115/SMS) — các phần phụ thuộc được đánh dấu **[EXT]** hoặc **[CẦN XÁC NHẬN]**.

## 1. Bối cảnh và phạm vi

DOCX mô tả hệ sinh thái 5 "surface" (Mobile App, Family/Caregiver, Hospital CRM, Partner Portal, Admin Console) và nền tảng Data/AI. **Phạm vi backend của Phase 16–17 chỉ là backend phục vụ 75 màn hình của Mobile App hiện có** (bao gồm trải nghiệm người thân trong cùng app). Hospital CRM, Admin Console, Insurance/Corporate, Marketplace, ESG, Gamification, Content/CMS không được thiết kế chi tiết (quy tắc "không tự mở rộng phạm vi"); kiến trúc chỉ chừa chỗ để thêm sau (xem §6).

Bảy hành trình DOCX ánh xạ vào phạm vi:

| Hành trình (DOCX) | Trong phạm vi backend | Ghi chú |
|---|---|---|
| 1. Wear & Monitor | Có | Ingestion API sẵn sàng; giao thức Watch chưa biết **[EXT]** |
| 2. Detect & Understand | Một phần | Hạ tầng insight/risk; mô hình nguy cơ cần duyệt lâm sàng — không tự tạo |
| 3. Alert & Act | Có | Engine cảnh báo; quy tắc lâm sàng chỉ bật khi được duyệt |
| 4. Family Care | Có (lõi) | Quan hệ, quyền chia sẻ, việc chăm sóc, thông báo |
| 5. Healthcare Connection | Một phần | Danh bạ, yêu cầu đặt lịch, yêu cầu dữ liệu từ cơ sở y tế; tích hợp HIS **[EXT]** |
| 6. Prevention Journey | Có | Mục tiêu, chương trình (nội dung chương trình cần duyệt lâm sàng) |
| 7. Ecosystem | Không | Ngoài phạm vi |

## 2. System Context Diagram

```mermaid
flowchart LR
  user([Người dùng / người đeo Watch])
  fam([Người thân / caregiver])
  watch[[PUSO Watch<br/>giao thức chưa có tài liệu]]
  app[PUSO Mobile App<br/>React SPA hiện tại → native sau]
  puso[(PUSO Backend<br/>Modular Monolith)]
  sms[[Nhà cung cấp SMS/OTP<br/>EXT]]
  push[[FCM / APNs<br/>EXT, giai đoạn mở rộng]]
  llm[[Nhà cung cấp LLM<br/>EXT, giai đoạn mở rộng]]
  his[[Bệnh viện / HIS<br/>EXT, dài hạn]]
  em[[Tổng đài 115 / đối tác cấp cứu<br/>EXT, cần thỏa thuận pháp lý]]

  user --> app
  fam --> app
  watch -- BLE --> app
  app -- HTTPS /api/v1 --> puso
  puso --> sms
  puso -. sau MVP .-> push
  puso -. sau MVP .-> llm
  puso -. dài hạn .-> his
  puso -. chưa thiết kế tích hợp .-> em
```

Ghi chú: trong bản web hiện tại, BLE không khả dụng ổn định trên mọi trình duyệt; đường Watch → App giả định một app native (hoặc Web Bluetooth trên trình duyệt hỗ trợ) — quyết định này chưa được đưa ra, xem `DEVICE_INTEGRATION_ARCHITECTURE.md`.

## 3. Container Diagram

```mermaid
flowchart TB
  subgraph client[Client]
    spa[PUSO Web/Mobile App<br/>services/index.ts → httpServices]
  end
  subgraph backend[PUSO Backend — một codebase NestJS]
    api[API process<br/>REST /api/v1 + OpenAPI]
    worker[Worker process<br/>BullMQ consumers]
  end
  pg[(PostgreSQL 16<br/>dữ liệu nghiệp vụ + đo sức khỏe)]
  redis[(Redis 7<br/>rate limit, hàng đợi BullMQ)]
  s3[(Object storage S3-compatible<br/>MinIO local)]
  ai[AI / Risk service<br/>Python FastAPI — giai đoạn mở rộng]

  spa -- HTTPS JSON --> api
  api --> pg
  api --> redis
  api -- presigned URL --> s3
  spa -- PUT/GET qua presigned URL --> s3
  worker --> pg
  worker --> redis
  worker --> s3
  worker -. HTTP nội bộ .-> ai
  api -. HTTP nội bộ .-> ai
```

| Container | Vai trò | Giai đoạn |
|---|---|---|
| API (NestJS) | REST API, xác thực, phân quyền, validation, audit | **MVP** |
| Worker (NestJS, cùng codebase, entrypoint khác) | Gửi OTP, tính rollup/baseline, đánh giá cảnh báo, phát thông báo, tạo báo cáo, quét tệp | **MVP** |
| PostgreSQL 16 | Nguồn sự thật duy nhất | **MVP** |
| Redis 7 | Rate limiting, BullMQ, khóa ngắn hạn | **MVP** |
| Object storage (MinIO local / S3-compatible) | Tài liệu y tế tải lên, báo cáo PDF | **Mở rộng** (khi làm Records/Upload — Phase 27) |
| AI/Risk service (FastAPI) | Suy luận mô hình đã duyệt, LLM gateway | **Mở rộng** (chỉ khi có mô hình/nhà cung cấp được duyệt) |
| WebSocket gateway | Đẩy sự kiện đổi quyền/cảnh báo realtime | **Mở rộng** — MVP dùng refetch + push |
| TimescaleDB | Lưu chuỗi thời gian quy mô lớn | **Dài hạn**, chỉ khi đạt ngưỡng ở `HEALTH_DATA_ARCHITECTURE.md` §8 |

## 4. Đánh giá công nghệ

| Công nghệ | Quyết định | Lý do |
|---|---|---|
| NestJS + TypeScript | **Dùng (MVP)** | Cùng ngôn ngữ với frontend (TS 5.9 strict); module system khớp modular monolith; DI giúp thay adapter ngoài (SMS, storage) khi test |
| PostgreSQL 16 | **Dùng (MVP)** | Quan hệ phức tạp (quyền, đồng thuận, lịch hẹn), ràng buộc toàn vẹn, partial unique index, partitioning theo tháng cho số đo |
| Prisma ORM | **Dùng (MVP), có giới hạn** | Type-safe, migration rõ ràng. Partition, check constraint, partial index, append-only trigger **viết bằng SQL thô trong migration** (Prisma không mô hình hóa được) — xem BACKEND_DECISIONS BD-05 |
| TimescaleDB | **Chưa dùng** | Khối lượng MVP (vài nghìn người dùng) vừa với PostgreSQL thường + bảng rollup; tiêu chí chuyển đổi ở HEALTH_DATA_ARCHITECTURE §8 |
| Redis | **Dùng (MVP)** | Rate limit OTP/đăng nhập, backend cho BullMQ. Không dùng làm cache dữ liệu sức khỏe trong MVP (tránh dữ liệu cũ sau thu hồi quyền) |
| BullMQ | **Dùng (MVP)** | Việc nền có retry: gửi SMS, rollup, thông báo, báo cáo |
| REST + OpenAPI 3.1 | **Dùng (MVP)** | `openapi.yaml` là hợp đồng giữa frontend và backend |
| WebSocket | **Hoãn** | Chưa có nhu cầu realtime bắt buộc; thông báo đẩy + refetch đủ cho MVP |
| MinIO / S3 | **Mở rộng** | Chỉ cần khi triển khai tải tệp thật |
| Docker Compose | **Dùng (dev)** | Postgres, Redis, MinIO, API, worker chạy local |
| Jest + Supertest | **Dùng (MVP)** | Unit + API integration test trên Postgres thật (container) |
| GitHub Actions | **Dùng (MVP)** | CI: lint, typecheck, test, migrate check, OpenAPI lint, build image. Không deploy tự động trong Phase 16–17 |
| Python FastAPI | **Mở rộng** | Cho AI/Risk service; giao tiếp qua hợp đồng HTTP nội bộ có version |
| Microservices, Kubernetes, Kafka | **Không dùng** | Không có nhu cầu đã chứng minh; tăng chi phí vận hành |

## 5. Kiến trúc logic: Modular Monolith

Một codebase, một database, ranh giới module rõ:

- Mỗi module sở hữu bảng của mình; module khác **không** truy vấn trực tiếp bảng đó mà gọi *public service* của module chủ (ngoại lệ có kiểm soát: truy vấn danh sách có join quyền dùng helper của module `access`, xem BACKEND_MODULE_DESIGN §3).
- Giao tiếp không đồng bộ giữa module bằng *domain event* trong tiến trình (`@nestjs/event-emitter`) cho việc nhẹ, và BullMQ cho việc nặng/cần retry. Sự kiện cần độ bền (ví dụ `measurement.ingested` → rollup) dùng **outbox table** để không mất khi tiến trình chết.
- Quyền truy cập dữ liệu sức khỏe luôn đi qua **Access Policy Decision Point** (`access` module) — một nơi duy nhất, tương ứng `src/services/access/policy.ts` của frontend.

Sơ đồ phụ thuộc module: `BACKEND_MODULE_DESIGN.md` §2.

## 6. Phân tầng MVP / mở rộng / dài hạn

| Tầng | Thành phần |
|---|---|
| **MVP (bắt buộc)** | Auth (đăng ký, OTP SMS, đăng nhập, refresh rotation, đăng xuất, phiên), Identity & hồ sơ, Health profile, Family relationships + invitations, Access grants + access requests + consents, Audit log, Health measurements (nhập tay + ingestion API), latest/series/rollup, Notifications inbox, Alerts (khung + cảnh báo kỹ thuật), Medications + dose events, Care tasks, Directory (bệnh viện/bác sĩ), Appointment requests |
| **Mở rộng** | Device pairing thật + firmware info (khi có tài liệu phần cứng), Records + file upload (MinIO, quét mã độc), Reports + share link, Emergency event lifecycle (không có điều phối thật), Programs & goals, AI insight/assistant qua LLM gateway, Push notification, WebSocket, đăng xuất từ xa/quản lý phiên trên UI, khôi phục tài khoản |
| **Dài hạn** | Risk engine ML (FastAPI) sau thẩm định lâm sàng, tích hợp HIS/FHIR, Hospital CRM, Admin Console, điều phối cấp cứu với đối tác, TimescaleDB/data warehouse, feature store, model registry/monitoring, Insurance/Corporate/Marketplace |

## 7. Nguyên tắc xuyên suốt

1. **Backend là ranh giới bảo mật.** Không tin `userId`, vai trò, phạm vi hay `memberId` từ client; danh tính lấy từ access token, quyền lấy từ DB tại thời điểm yêu cầu.
2. **Mặc định từ chối**, phạm vi dữ liệu theo 10 scope đã có ở frontend (`summary, vitals, insights, alerts, meds, appointments, records, sos, device, contact`).
3. **Không giả lập thành công.** Chức năng phụ thuộc hệ thống ngoài chưa có (115, SMS thật trong dev, BLE, HIS) trả trạng thái trung thực (`not_supported`, `simulated`, `pending_provider`).
4. **Không tự tạo thuật toán lâm sàng.** Mọi ngưỡng/quy tắc/mô hình y khoa là dữ liệu cấu hình có version, trạng thái duyệt và người chịu trách nhiệm lâm sàng (DOCX XLV). Khi chưa có bản duyệt, tính năng tương ứng trả `not_available`/`insufficient_data`.
5. **Dữ liệu tối thiểu, có nguồn gốc.** Mỗi số đo mang `source`, `quality`, `verification`; dữ liệu nhập tay không bao giờ được gắn nhãn thiết bị/đã xác minh.
6. **Mọi truy cập dữ liệu sức khỏe của người khác đều được ghi audit** và hiển thị lại cho chủ dữ liệu (màn 21b).
7. **Đơn giản trước.** Một database, một codebase, hai process (api/worker).

## 8. Liên kết tài liệu

| Chủ đề | Tài liệu |
|---|---|
| Module, trách nhiệm, sự kiện | BACKEND_MODULE_DESIGN.md |
| Bảng, ràng buộc, vòng đời | DATABASE_DESIGN.md, ERD.md |
| Dữ liệu sức khỏe | HEALTH_DATA_ARCHITECTURE.md |
| API | API_DESIGN.md, openapi.yaml |
| Frontend ↔ API | FRONTEND_API_MAPPING.md |
| Phân quyền | AUTHORIZATION_MATRIX.md |
| Bảo mật | SECURITY_ARCHITECTURE.md, THREAT_MODEL.md |
| AI / nguy cơ đột quỵ | AI_INTEGRATION_ARCHITECTURE.md |
| PUSO Watch | DEVICE_INTEGRATION_ARCHITECTURE.md |
| Triển khai | DEPLOYMENT_ARCHITECTURE.md |
| Lộ trình | BACKEND_IMPLEMENTATION_PLAN.md |
| Quyết định | BACKEND_DECISIONS.md |
| Tiến độ | BACKEND_PROGRESS.md |
