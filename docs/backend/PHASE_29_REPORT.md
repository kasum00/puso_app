# PHASE 29 — Frontend Integration — Báo cáo

**Trạng thái:** 🟡 xong cục bộ **một phần có giới hạn**, **chưa sẵn sàng production**. Commit cục bộ trên `f163494`, chưa push. Phase 23 (thiết bị) vẫn hoãn.

> **Không phải mọi màn đều đã nối.** Ma trận 75 màn (đếm tự động): **R 21 · P 6 · U 4 · D 33 · D23 7 · L 4** — xem cuối `FRONTEND_API_MAPPING.md`. Không có mô hình rủi ro, LLM, thiết bị, bệnh viện, SMS/push hay điều phối cấp cứu thật.

## 1. Preflight
- **Test tích hợp mặc định không xanh trong một lần chạy.** Cổng cuối: `test:int` mặc định lần 1 = 524/526 + 1 suite lỗi (`notifications` hook, `database` worker start — timeout 5 s — và 1 lỗi test thật, xem dưới); lần 2 (sau sửa) = **526/526 test qua nhưng 1 suite (`notifications`, hook `afterAll`) vẫn lỗi timeout 5 s, exit 1**. Chạy chẩn đoán `--testTimeout=30000` (chỉ cờ CLI): **29/29 suite, 526/526, exit 0**. Hai kết quả này **tách bạch**; không đổi timeout/cấu hình nào.
- Chẩn đoán: mọi test lỗi đều qua khi chạy riêng; worker start/stop ≈ 0,3 s khi chạy một mình; lỗi **khác nhau mỗi lần** và cũng xảy ra khi loại hai suite `risk-*` ⇒ không do Phase 28. **Phát hiện:** `testTimeout: 30_000` trong project `integration` của `backend/jest.config.js` **không có hiệu lực** (mặc định thực tế 5 s; xác minh bằng spec tạm). **Nguyên nhân chậm gián đoạn: chưa xác định.** Không tăng timeout toàn cục, không retry.
- **Lỗi test thật được sửa:** `access-flow.spec.ts` (audit trail) quét `/172|…/` khớp với số ngẫu nhiên trong UUID/timestamp (cùng loại lỗi `12345` ở Phase 28) ⇒ `\b172\b`.
- **FastAPI image:** build `puso-risk-engine:p29`; smoke: `/healthz` 200, thiếu token 401, kết quả `withheld_low_confidence` + `validation_status=development`, uid 10001; `APP_ENV=production` ⇒ từ chối khởi động (exit 1), token < 16 ký tự bị từ chối. Trivy ban đầu 7 HIGH (đều có bản vá, gói Debian) ⇒ thêm `apt-get upgrade` vào Dockerfile ⇒ `--ignore-unfixed` HIGH/CRITICAL = 0.

## 2. Đã làm
- **`apiClient`** (`src/services/http/client.ts`): lỗi RFC 9457 (`ApiError`, `NetworkError`, `AccessDeniedError`), token chỉ ở bộ nhớ, refresh single-flight (promise dùng chung + Web Locks + `BroadcastChannel`), phát lại chỉ GET/PUT/DELETE hoặc POST có `Idempotency-Key`, `SESSION_REVOKED` ⇒ đăng xuất cục bộ + xóa cache/chat + chuyển `/welcome`.
- **`httpServices`** cho 10 nhóm: auth, consent, access, family (một phần), risk, ai, alert, notification, emergency, medication. `VITE_API_MODE=mock|http`; nhóm chưa nối: build production ở chế độ http không khởi động trừ khi `VITE_ALLOW_MOCK_GROUPS=true` (banner "bản review"); lỗi API **không** rơi về mock.
- **UI trung thực:** nguy cơ (`not_available`/`insufficient_data`/`consent_required`; không điểm/mức/yếu tố giả), AI (`AI_UNAVAILABLE` + nhắc 115), SOS (không nhãn mô phỏng, "PUSO không tự gọi cấp cứu — gọi 115", không địa chỉ mẫu), mật khẩu ≥ 8 (C12), OTP thật + gửi lại, ngày hôm nay thật ở màn thuốc.
- Proxy `/api` (cookie `__Host-` yêu cầu cùng origin) cho `dev`/`preview`; `APP_ORIGIN` backend phải bằng origin frontend.

## 3. Kiểm chứng (cổng cuối, mã thoát thật)
| Kiểm tra | Kết quả |
|---|---|
| backend lint, typecheck, build, openapi:sync, prisma validate, db:status/immutable/drift | exit 0 |
| backend unit | exit 0 |
| backend integration mặc định | **lỗi** (§1): 526/526 test qua, 1 suite timeout hook 5 s |
| backend integration `--testTimeout=30000` (chẩn đoán) | 29/29 suite, 526/526, exit 0 |
| frontend lint, typecheck, build | exit 0 |
| frontend vitest | 157/157 (142 cũ + 15 mới `http-client.test.ts`) |
| **E2E thật frontend→backend** (`npm run test:e2e:real`) | **7/7** (+ lần chạy cổng: 7 passed) |
| E2E mock hiện có (`npm run test:e2e`) | 11/11 |
| `npm audit --omit=dev` | 0 |
| `npm audit` đầy đủ | exit 1: 20 moderate (devDependencies, không đổi) |
| Docker build runtime, migrate, risk-engine | exit 0 |
| Gitleaks (src, docs, .github, git history, e2e-real, risk-engine) | sạch |
| Trivy `--ignore-unfixed` HIGH/CRITICAL | backend 0, migrate 0, risk-engine 0 (sau `apt-get upgrade`) |
| Trivy không `--ignore-unfixed` | backend, migrate: vẫn exit 1 (OS chưa có bản vá — **vẫn chặn production**); risk-engine chưa chạy lại không-ignore-unfixed |

**E2E thật** (cô lập: DB `puso_test`, Redis db 14, dữ liệu tổng hợp, API + worker thật, OTP từ log worker dev): đăng ký→OTP→giữ phiên qua reload→đăng xuất (storage chỉ còn tùy chọn UI); sai mật khẩu + mật khẩu <8; nguy cơ/AI trung thực; 401 đồng thời ⇒ đúng **một** `POST /auth/refresh`; thu hồi quan hệ gia đình; SOS; thuốc (liều hôm nay, đánh dấu đã uống lưu ở máy chủ).

## 4. Giới hạn chưa giải quyết (không giấu)
1. **Chưa nối:** `user, health (số đo 04–06e, 71), appointment, record, report, device`, mời/phân quyền gia đình (12a–12d), onboarding PATCH, chương trình/mục tiêu. Hệ quả: **chưa có** tải tệp an toàn/quarantine/tải xuống, snapshot báo cáo + link chia sẻ, yêu cầu lịch hẹn (trạng thái pending) ở frontend; API các phần này đã kiểm chứng ở Phase 25–26 nhưng **chưa có E2E frontend** (còn thiếu theo yêu cầu spec: quarantine, báo cáo).
2. **BD-80:** reload trang giữa lúc refresh đang bay làm mất phiên (cookie xoay không được lưu ⇒ coi là tái sử dụng). Chưa có cửa sổ ân hạn.
3. Ngày "02/12/2026" cố định còn ở một số màn mock (04, 09, 12d, 08a …) — chỉ sửa màn thuốc.
4. Test tích hợp mặc định nhạy tải (§1) — nguyên nhân gốc chưa biết; `testTimeout` project không hiệu lực.
5. Trợ giúp thị giác: không chạy lại toàn bộ visual audit; chỉ các màn đã chạm (rủi ro, SOS, thuốc, đăng ký/OTP) được kiểm qua E2E; **chưa so ảnh** 75 màn.
6. Không dùng MSW (lệch kế hoạch): test client bằng fetch giả, E2E bằng backend thật.
7. Mọi chặn production cũ giữ nguyên (OS HIGH/CRITICAL, CI GitHub chưa chạy, audit dev 20 moderate, S3/SMS/push production, không có mô hình).

## 5. Chạy cục bộ để review (dữ liệu tổng hợp)
1. Backend: `docker start` Postgres/Redis dev; trong `backend/`: `npm run build`, rồi `NODE_ENV=development APP_ORIGIN=http://localhost:5173 PORT=3000 node dist/main.js` và `node dist/worker.js > worker.log` (SMS `log` — OTP in ra log worker, không gửi đi đâu).
2. Frontend: `VITE_API_MODE=http VITE_ALLOW_MOCK_GROUPS=true npm run dev` (proxy `/api`→`VITE_PROXY_TARGET`, mặc định `http://127.0.0.1:3000`).
3. Tài khoản test: đăng ký trên UI (`/register`, SĐT bất kỳ dạng 09xxxxxxxx, mật khẩu ≥ 8), lấy OTP 6 số từ log worker (`OTP (register) = …`). Không có tài khoản dựng sẵn; không dùng dữ liệu thật.
4. Tự động: `npm run test:e2e:real` (dựng API+worker+preview trên cổng 3110/3912/4174, DB `puso_test`).

## 6. Phạm vi chính xác của Phase 30 (không bắt đầu)
**Phase 30 — Performance & Security Testing** (PHASE_REGISTRY): k6 (ingest, series, list); OWASP ASVS L2 + API Top 10; pentest bên ngoài [EXT, khuyến nghị]; rà soát threat model; quét phụ thuộc/image. Chấp nhận: p95 < 300 ms cho đọc chính; không còn lỗ hổng cao/nghiêm trọng mở. Đề xuất đưa vào đầu vào: BD-80 (cửa sổ ân hạn refresh), nguyên nhân timeout test, và 17 phát hiện OS. **Việc nối nốt các nhóm D (§4.1) chưa thuộc phạm vi đã đăng ký của Phase 30** — cần quyết định của chủ sản phẩm (mở lại Phase 29 hay đánh số mới).
