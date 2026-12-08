# Phase 31 — Operations Readiness (báo cáo)

> Tiếp nối `13ebeb1`. **Chỉ đạt sẵn sàng CỤC BỘ.** Staging và production **chưa đạt** (`RELEASE_READINESS.md` §B–C). Chưa push/deploy; không dịch vụ trả phí, không truyền dữ liệu ra ngoài. Pentest ngoài, tải quy mô thật, CVE OS chưa vá và CI từ xa **vẫn là chặn**.

## 1. Preflight còn lại từ Phase 30 (đo cục bộ, dữ liệu tổng hợp, 1 máy i7-14700HX/23,7 GB)
| Hạng mục | Kết quả |
|---|---|
| Upload 15 MiB (initiate→PUT→quét) | PDF đúng 15 MiB: initiate+PUT 233–325 ms, quét 412–1.721 ms (lượt đầu lạnh), kết quả `clean`; 15 MiB+1 ⇒ 413. RAM clamd ≈ 948 MiB (giới hạn Docker 11,5 GiB) |
| ClamAV song song | 8 payload 15 MiB cùng lúc: tường 0,5–1,8 s, 7 `clean` + 1 EICAR `infected` (đúng), không treo; RAM clamd ≈ 951 MiB |
| Hạn mức dung lượng | **Đã thêm** `FILE_USER_QUOTA_BYTES` (BD-91): vượt ⇒ 409 `LIMIT_REACHED`; đúng ngưỡng vẫn qua; người dùng khác không ảnh hưởng (test) |
| Env refresh-key | Test chạy được: staging/production thiếu `REFRESH_DERIVATION_KEY` bị từ chối; trùng pepper bị từ chối; adapter dev bị từ chối cùng lúc; lỗi không chứa giá trị bí mật (`unit/phase31.spec.ts`). Sửa nhận định cũ: `loadEnv` báo **tất cả** vấn đề, không chỉ vấn đề đầu |
| Backfill liều | Có chặn trên 90 ngày (BD-90): lịch 5 lần/ngày, 400 ngày không liều → 490 hàng, cũ nhất 90 ngày, 55–185 ms; chạy lại tạo 0; sau `markMissed` không còn liều quá hạn `scheduled` |
| 429 tách khỏi thông lượng thành công | k6 nay xuất `ok_2xx`, `limited_429`, `success_rps`. Đọc 100 VU/60 s: 16.815 req, **278,7 req/s thành công, 0 429**, p50 49,5/p95 121,8/p99 187,2 ms. Ingest 100 VU/45 s: 67,5 và 63,6 lô/s thành công, **0 429** (máy chủ là nút thắt, không phải rate limit). Đọc 20 VU không think time/30 s: 16.791 req, **200 req/s thành công (6.000 = 20 người × 300/phút), 10.791 429 (64,3%)**, 0 lỗi khác — rate limit bị ép đúng, không nới. Nhận định "ingest 95,6% bị 429" ở Phase 30 **không tái lập** ở lượt này (xem §6) |
| E2E mock và thật chạy lại trên backend cuối | **mock 11/11, thật 14/14** |

## 2. Đã triển khai (Phase 31, cục bộ)
- **Cảnh báo vận hành** (BD-92): `src/worker/ops-alerts.ts` + `ops-status.ts`; worker ghi `ops alert` mỗi phút và phục vụ `/internal/ops-status` (loopback). Phủ: backlog/thất bại hàng đợi (SOS 30 s = critical), outbox kẹt, scanner chết (critical, fail closed), tuổi chữ ký ClamAV (`zVERSION`, > 3 ngày), kho đối tượng chết (critical), quét kẹt > 15 phút, scanner/kho chưa cấu hình. Thử với clamd và MinIO thật (không alert) và với bản chết (critical trong ≤ 8 s).
- **Sao lưu/khôi phục** (BD-93): `ops:backup|verify|restore`. Diễn tập thật trên DB kiểm thử (34,9 MB, 1.377 tệp `clean`): sao lưu ≈ 8 s; verify ≈ 30 s: checksum khớp, 9 bảng cùng số hàng, **1.377 tệp đọc lại từ MinIO tạm có SHA-256 khớp**, DB/volume/container tạm đã xóa. Bản sửa 1 byte bị từ chối; `restore` vào DB đã tồn tại bị từ chối. Phát hiện lệch DB↔bucket được liệt kê trong manifest.
- **Env/secret** : `ops:validate-env` (chạy `loadEnv` thật + placeholder, https, role runtime, không migrator, log, công tắc xóa); chỉ in tên biến.
- **DB kiểm thử** : `test:int:fresh`, dọn DB mồ côi trong `global-setup`; gate đầy đủ chạy trên DB **tạo mới** và đạt.
- **Lưu giữ/xóa** (BD-94): `RETENTION_POLICY.md` + test khóa; không thêm xóa tự động.
- **Tài liệu:** `runbooks/{local-operations,incident-response,deploy-migrate-rollback}.md`, `RELEASE_READINESS.md`, `HANDOVER.md`; cập nhật PHASE_REGISTRY, PLAN, DEPLOYMENT/THREAT_MODEL, báo cáo Phase 30.

## 3. Lỗi thật phát hiện nhờ chạy trên DB mới (đã sửa)
`access-perf.spec` seed lần đầu dùng nhiều lệnh `ANALYZE` trong một prepared statement ⇒ luôn lỗi trên DB trống (bị che vì DB tích lũy đã seed). Tách từng lệnh. Lỗi này khi xảy ra còn làm Jest **không thoát** sau khi chạy xong (tay cầm mở của suite hỏng) — khớp với các lần treo trước đó; không tái lập khi suite xanh.

## 4. Cổng chất lượng (lần chạy cuối)
Backend: openapi:sync, lint, typecheck, build, **unit 228/228**, Prisma validate, db:status/immutable/drift — đạt. **Integration (DB tạo mới): 33 suite / 550 test đạt** (gồm độ phủ hợp đồng OpenAPI). Frontend: lint, tsc, **vitest 157/157**, build — đạt; **E2E mock 11/11, E2E thật 14/14**. `npm audit --omit=dev` backend và frontend: 0. Gitleaks (src, docs, .github, e2e-real, risk-engine, backend/src, backend/scripts): không rò rỉ. Docker build `p31` (backend, migrate, risk-engine): Trivy bản có bản vá = **0**; tính cả chưa có bản vá: backend/migrate 17 (16 HIGH, 1 CRITICAL), risk-engine 47 HIGH — **không triệt tiêu, vẫn chặn production**. 20 moderate ở devDependencies như cũ. Lint/typecheck chạy lại sau sửa `access-perf`. Lưu ý quy trình: lần gate đầu hỏng do **tôi chạy hai tiến trình test đồng thời** (đã dừng, chạy lại sạch).

## 5. Phân biệt mức sẵn sàng
| Mức | Kết luận |
|---|---|
| Cục bộ | **Đạt** — bằng chứng ở §1–4 |
| Staging | **Chưa đạt** — thiếu hosting/IaC/secret manager, SMS thật, pager/dashboard, CI từ xa chưa từng chạy, object storage/ClamAV thật, diễn tập trên hạ tầng thật |
| Production | **Chưa đạt** — pentest ngoài, tải quy mô thật, CVE OS chưa vá, PITR thật, pháp lý (đồng thuận, lưu giữ/xóa, thông báo vi phạm), xóa dữ liệu thật, break-glass, clinical owner, Phase 23/LLM/mô hình nguy cơ/thanh toán/bệnh viện |

## 6. Giới hạn trung thực
- Số đo: một máy, API chạy trong tiến trình Jest chung tài nguyên với DB/Redis/k6; không phải năng lực production. Ingest 95,6% 429 của Phase 30 là lượt không think time ban đầu, **lượt chạy lại không cho 429**; kết luận chỉ là "máy chủ giới hạn trước rate limit ở tải này", không kết luận gì hơn.
- Sao lưu object là sao chép tệp volume (crash-consistent; nhất quán khi dừng api/worker). Không có mã hóa, ngoài máy, PITR; RPO/RTO **chưa đo**.
- Cảnh báo chỉ nằm ở log và endpoint loopback; **không ai được gọi**. Ngưỡng chưa được vận hành thực tế hiệu chỉnh.
- Hạn mức 1 GiB và backfill 90 ngày là mặc định kỹ thuật chờ sản phẩm duyệt. PDF có nội dung chủ động vẫn chỉ dựa vào ClamAV + `attachment`; presigned không thu hồi trong TTL.
- Bản dựng `p31` chưa chạy trong CI từ xa.

## 7. Việc còn lại cần phụ thuộc ngoài / quyết định
Xem `HANDOVER.md` §6 và `RELEASE_READINESS.md` §B–C (đầy đủ, có người sở hữu). Không bắt đầu phase mới; Phase 23 vẫn hoãn.
