# Phase 30 — Hiệu năng & Bảo mật (báo cáo)

> Tiếp nối `9a85e7f`. **Cục bộ, dữ liệu tổng hợp, một máy. Không phải bằng chứng về quy mô production hay an toàn của mô hình thật** (không có thiết bị/LLM/mô hình nguy cơ/SMS thật). Chưa push/deploy; chưa bắt đầu Phase 31.

## 1. Môi trường đo
i7-14700HX (28 luồng logic), 23,7 GB RAM, Windows 11 + Docker Desktop. **API chạy trong tiến trình Jest (ts-jest) cùng máy với Postgres 16, Redis, MinIO, ClamAV và k6** (đối thủ tài nguyên lẫn nhau → số đo bảo thủ về CPU nhưng không đại diện cho hạ tầng thật). Tái dùng hạ tầng sẵn có; thêm `npm run perf:serve` (harness) + `backend/perf/k6/{reads,ingest}.js`. Seed qua đăng ký công khai, mỗi người dùng một `X-Forwarded-For` — **không nới rate limit** (300 req/phút/người, 60/phút/IP công khai).

## 2. Kết quả hiệu năng (đo trước khi tối ưu; chỉ sửa nút thắt đã xác nhận)
Tập dữ liệu k6: 120 người dùng × 14 ngày (≈ 53,7k số đo), fixture ingest.

| Tải | Thời lượng | Yêu cầu | Throughput | p50 | p95 | p99 | Lỗi ≠429 |
|---|---|---|---|---|---|---|---|
| Đọc, 100 VU (9 endpoint, think 0,3 s) | 60 s | 16.478 | 273 req/s | 55,5 ms | 134,2 | 205,9 | 0 |
| Đọc, 240 VU | 60 s | 33.832 | 560 req/s | 125,8 | 196,8 | 250,4 | 0 |
| Ingest 100 bản ghi/lô, 100 VU (think 0,5 s) | 45 s | 3.301 lô | 71,8 lô/s ≈ 7,2k dòng/s | 925 | 1.114 | 1.282 | 0 (7,9% 429) |
| Ingest 5 VU | 20 s | 150 lô | — | ~161 (avg) | 218 | — | 0 |

- **Đạt tiêu chí kế hoạch (p95 < 300 ms đọc chính)** ở 100 và 240 VU trên máy này. Chậm nhất: `vitals/latest` p95 172 ms @100 VU (baseline tính lúc đọc). Không có lỗi 5xx. 429 là hành vi thiết kế (ingest không think time: 95,6% bị rate-limit; không nới).
- Phase 22 backlog (`health-perf`, 971.772 dòng, 300 người nền, 44 partition): `latest` p50 75 / p95 152 ms; baselines p50 71 / p95 86; series giờ 7d p50 16 / p95 37; ngày 60d p50 14 / p95 22; ingest 500/lô: 2.765 dòng/s tuần tự, 4.240 dòng/s song song 4; replay idempotent 30,5 ms; plan chỉ chạm 1 partition, `latest` dùng index (0,37 ms). **Quyết định: không đổi baseline sang tính sẵn** — chi phí 70 ms/yêu cầu nằm dưới ngưỡng, đổi sẽ thay ngữ nghĩa trung vị (`median_28d_v0`) mà chưa có chủ sở hữu lâm sàng; giữ ở backlog.
- Phân quyền (`access-perf`): quyết định p50 2,8 / p95 10,8 ms; danh sách 300 quyền p50 11,6 / p95 15,7; HTTP chủ sở hữu p50 7,1 / p95 11,1; người được ủy quyền p50 15,8 / p95 55,3.
- Tệp (`phase25-perf`): quét 20 KB/200 KB/2 MB p50 35/43/113 ms; 12 tệp xả tuần tự 744 ms. **Chưa đo** 15 MiB, clamd dưới tải đồng thời, RAM clamd (còn lại, §6).
- **Sửa nút thắt thật (BD-86):** quét toàn cục sinh liều **≈ 8,3–9,5 s → ≈ 125–134 ms** (1.199→1.202 thuốc, 53,6k liều; ~70×), `markMissed` ≈ 51 ms; đồng thời **sửa mất liều khi worker ngừng > 14 ngày** (test ngừng 33 ngày: trước 0 liều, sau phục hồi ≥ 17 và `markMissed` đóng hết). Các đường đọc/ingest không đổi mã nên không chạy lại (không có "sau").

## 3. Bảo mật — quét có hệ thống (`phase30-security.spec.ts`, theo `openapi.yaml`, tự phủ operation mới)
- **API2/BFLA:** mọi operation đã triển khai và không công khai → ẩn danh nhận 401.
- **API1/BOLA:** dùng userId người khác làm `{memberId}` (>15 operation) → 4xx, không 2xx/5xx, không lộ chuỗi; ID lạ ở mọi path param khác (>30 operation) không bao giờ 2xx/5xx; IDOR tài nguyên thật (số đo, thuốc, mục tiêu, báo cáo, link chia sẻ, sự kiện khẩn cấp): B nhận 403/404/422 và danh sách B không chứa dữ liệu A. **Không tìm thấy lỗ hổng authz.**
- **Tệp:** TOCTOU vé tải lên — PUT lại EICAR cùng kích thước bằng vé cũ sau khi quét sạch không đổi byte tải xuống (bản sạch ở khóa mới; test mới ở `records.spec.ts`). SigV4 viết tay: vé ký content-type + content-length, GET ép `attachment` + tên đã làm sạch, TTL 30–900 s (mặc định 300). Phần còn lại ở §6.
- **Auth/phiên:** tách khóa dẫn xuất kế nhiệm refresh (BD-87); rủi ro phát lại của BD-85 (≤ 3 s, trước khi kế nhiệm được dùng) **giữ nguyên là rủi ro đã chấp nhận**, không nới.
- **Ranh giới AI/risk:** risk-engine bị giới hạn tài nguyên (BD-89; kiểm bằng script TestClient: 200/422/422/413); AI giữ 30 tin/giờ/người, 200 tin/hội thoại; không có LLM/mô hình thật nên không có tuyên bố an toàn.
- **Phụ thuộc/bí mật:** xem §5.

## 4. Lỗi OTP chập chờn — đã xác định (BD-88)
Nguyên nhân: số điện thoại test ngẫu nhiên trùng tài khoản có sẵn trong DB test tích lũy (≈ 30k tài khoản `+849…`) → máy chủ trả decoy `account_exists` (đúng thiết kế) nên không có OTP; xác suất ≈ 14%/lượt chạy và tăng theo DB. Thông báo lỗi chẩn đoán mới **đã bắt được đúng cơ chế** (`provider calls for this number: account_exists`) ở lượt gate, khi bản sinh số đầu tiên (giây × 1000 trong dải cũ) vẫn trúng 1 tài khoản ngẫu nhiên cũ; sửa cuối: dải `+846…` không có tài khoản cũ, theo centisecond (`uniquePhone`); **không retry, không tăng timeout**. Test chứng minh decoy và tính duy nhất. Giới hạn: không bắt lại được lần lỗi gốc.
Phát hiện phụ: harness hiệu năng của Phase 30 từng dùng tiền tố `+8470` trùng `health-perf` và làm vỡ dọn dẹp của nó (users có consent không xóa được, ledger append-only) → đổi tiền tố harness và `health-perf` nay chỉ xóa dữ liệu sức khỏe của user có consent.

## 5. Phụ thuộc, CVE, bí mật
Đo lại ở Phase 30 (image tag `p30`): `npm audit --omit=dev` backend và frontend: **0**; 20 moderate chỉ ở devDependencies (jest), không đổi. Gitleaks (src, docs, .github, e2e-real, risk-engine, lịch sử git): **không rò rỉ**. Trivy HIGH/CRITICAL **có bản vá**: backend, migrate, risk-engine = **0**. Tính cả lỗ hổng chưa có bản vá: backend/migrate 17 (16 HIGH, 1 CRITICAL), risk-engine 47 HIGH (nền `python:3.12-slim`; không đổi so với `p2911`) — **không triệt tiêu, vẫn chặn production**, quyết định image nền ở Phase 31.

## 6. Rủi ro còn lại / chưa giải quyết
Pentest bên ngoài [EXT] chưa có; ASVS L2 chưa có người thẩm định độc lập (chỉ quét tự động ở trên); CVE OS Debian chưa vá; chưa đo 15 MiB, clamd đồng thời/RAM; chưa có hạn mức dung lượng/người dùng (chỉ 20 upload chưa xong/giờ); PDF có nội dung chủ động vẫn chỉ dựa vào ClamAV + tải xuống bắt buộc `attachment` (không sanitize PDF); vé presigned không thu hồi trong TTL; link chia sẻ theo IP phụ thuộc `trust proxy` đúng ở production; quy mô thật (nhiều node, DB riêng, mạng) chưa đo; mô hình nguy cơ/LLM/thiết bị (Phase 23) chưa có; mọi chặn production cũ (hosting BD-15, pháp lý, PITR…).

## 7. Cổng chất lượng
Backend: openapi:sync, lint, typecheck, build, unit (211), prisma validate, db:status, db:immutable, db:drift — **đạt**. **Integration: 32 suite / 544 test đạt** (gồm độ phủ hợp đồng OpenAPI ở teardown). Lượt gate đầu có 1 lỗi `alerts.spec` (OTP — chính là cơ chế BD-88, bản sinh số đầu chưa đủ) → sửa rồi chạy lại toàn bộ; trước đó có 2 lượt hỏng do **tôi chạy hai `test:int` đồng thời trên cùng DB/Redis** (lỗi quy trình, không phải lỗi sản phẩm; đã dừng tiến trình treo và chạy lại sạch). Frontend: lint, tsc, vitest 157/157, `npm audit --omit=dev` 0 — **đạt**; **E2E (mock/thật) không chạy lại** vì frontend không đổi (backend chỉ thêm biến tùy chọn `REFRESH_DERIVATION_KEY`). Docker build backend/migrate/risk-engine `p30`, Gitleaks, Trivy: xem §5.

## 8. Phạm vi chính xác của Phase 31 (không bắt đầu)
Operations Readiness: chọn hosting (BD-15) sau đánh giá pháp lý; IaC; secret manager; PITR + diễn tập khôi phục; runbook/on-call; dashboard + cảnh báo (tuổi hàng đợi SMS/quét/thông báo/khẩn cấp, chữ ký ClamAV, dung lượng bucket, hàng quét kẹt, job sinh liều); sao lưu DB + bucket cùng nhau; cô lập/dọn DB test và lỗi teardown `migrations.spec`; chính sách lưu giữ/xóa; quyết định image nền Debian (CVE chưa vá); chuyển `REFRESH_DERIVATION_KEY` và các bí mật vào secret manager; quyết định hạn mức dung lượng/người dùng; giám sát lượt xem link chia sẻ.

## 9. Cập nhật Phase 31 (các mục còn lại ở §6)
15 MiB và quét ClamAV song song đã đo; hạn mức dung lượng/chủ dữ liệu đã thêm (BD-91); kiểm tra env refresh-key chạy được bằng test; backfill liều có chặn trên (BD-90); 429 báo riêng khỏi thông lượng thành công; E2E mock/thật chạy lại. Xem `PHASE_31_REPORT.md`.
