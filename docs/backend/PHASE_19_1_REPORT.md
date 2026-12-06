# PHASE 19.1 REPORT — Backend Foundation and Authentication Hardening

Ngày: 06/12/2026. Cơ sở: `283570e` (Phase 19). Frontend giữ nguyên tại `ee7f3eb`. Audit nguồn: [`PHASE_16_19_AUDIT.md`](PHASE_16_19_AUDIT.md) (giữ nguyên làm bằng chứng lịch sử). Danh sách phase: [`PHASE_REGISTRY.md`](PHASE_REGISTRY.md).

**Commit:** một commit local có thông điệp bắt đầu bằng `Phase 19.1` — tra bằng `git log --grep "Phase 19.1"`. Một commit không thể chứa chính hash của nó, nên hash không được ghi trong file này. **Chưa push.**

## 1. Kết luận ngắn
- Mọi hạng mục của yêu cầu Phase 19.1 đã được làm ở mức *cục bộ* và có kiểm chứng ở §6.
- **CI trên GitHub chưa chạy lần nào** (chưa push, chưa có ủy quyền). Kết quả cục bộ **không** phải bằng chứng GitHub CI xanh. H-1 vì vậy chỉ ở trạng thái "đã chạy tương đương cục bộ", không phải "đã đóng".
- Không có nhà cung cấp SMS thật; staging/production vẫn từ chối khởi động (BD-26). Không có pentest. Đây **không** phải tuyên bố an toàn hay tuân thủ pháp luật/tiêu chuẩn y tế.

## 2. Nguyên nhân gốc của các phát hiện
| Nhóm | Nguyên nhân gốc |
|---|---|
| H-2, M-2, M-3 | Phase 16–17 viết DoD ("OpenAPI sinh từ code", "migration tiến/lùi") chưa kiểm khả thi; Phase 18–19 không có bước đối chiếu tài liệu ↔ mã |
| M-1, M-10, M-7 | Phase 19 làm đường nhanh nhất cho OTP/khóa/thu hồi (gửi SMS đồng bộ, khóa tài khoản theo số lần sai, guard chỉ kiểm cache Redis) mà chưa phân tích kẻ tấn công |
| M-6 | Frontend có link "Đăng nhập bằng OTP" nhưng thiết kế API không có endpoint tương ứng |
| M-8, M-9 | Chọn công cụ theo thuận tiện (tự cài JWS vì `jose` là ESM; Prisma 6 CLI kéo phụ thuộc lỗi thời) |
| H-1, M-11 | Không có bước nghiệm thu giữa các phase và không có quyền push |

## 3. Thay đổi, file, migration, endpoint
**Endpoint mới:** `POST /api/v1/auth/otp/login/start` (202). `openapi.yaml` 0.2.0: 16 operation `x-implemented: true`.

**Migration mới:** `20261204000100_auth_hardening` — `locked → suspended`, `revoke_reason` (+`account_suspended`, `account_deletion`), `delivery_status` (+`cancelled`), index A17-05 (`auth_sessions` ×3, `otp_challenges` ×2, `refresh_tokens_replaced_by_idx`; index một phần cũ được thay).

**Mã nguồn (`backend/`):**
| Vùng | File chính |
|---|---|
| Trạng thái và phiên | `common/auth/session-state.ts` (mới), `auth.guard.ts`, `modules/auth/account-access.service.ts` (mới), `sessions.service.ts`; xóa `common/auth/session-revocation.ts` |
| Đăng nhập, OTP, throttle | `auth.service.ts`, `auth.controller.ts`, `schemas.ts`, `common/rate-limit/rate-limiter.ts` |
| SMS bất đồng bộ | `infra/sms/sms-queue.ts` (mới), `otp.service.ts`, `common/crypto/hashing.ts` (`seal/unseal`), `worker.ts`, `app.module.ts`, `config/env.ts` |
| JWT | `common/auth/jwt.ts` (chuyển sang `jose`) |
| Hợp đồng | `contract/request-bodies.ts` (mới), `scripts/openapi-sync.ts` (mới) |
| Migration/Docker/CI | `scripts/check-migrations-immutable.js`, `scripts/prune-dev-optional.js`, `Dockerfile` (target `runtime`/`migrate`), `.github/workflows/backend-ci.yml`, `package.json` (`overrides`, scripts) |

**Test mới:** `test/unit/contract.spec.ts`; `test/integration/{auth-hardening,contract,migrations,shutdown}.spec.ts`; `test/support/{contract.ts,esm-to-cjs.js}`; contract-setup/global-teardown.

**Tài liệu:** mới — `PHASE_REGISTRY`, `MIGRATION_POLICY`, `runbooks/jwt-key-rotation`, báo cáo này; cập nhật — DATABASE_DESIGN, ERD, BACKEND_MODULE_DESIGN, API_DESIGN, openapi.yaml, AUTHORIZATION_MATRIX, FRONTEND_API_MAPPING, SECURITY_ARCHITECTURE, THREAT_MODEL, BACKEND_DECISIONS (BD-16/21/23 sửa; BD-27…32 mới), BACKEND_PROGRESS, BACKEND_IMPLEMENTATION_PLAN, CHANGELOG, README (gốc và `backend/`), `.env.example`.

## 4. Quyết định bảo mật
- **Không có mã OTP chung hay đường vòng xác thực.** OTP login luôn 202; số không đủ điều kiện nhận challenge mồi; OTP đúng nhưng tài khoản bị tạm ngưng → 403, không cấp token (BD-29).
- **PostgreSQL là nguồn sự thật của phiên**; Redis chỉ là cache. Redis mất dữ liệu → hỏi DB; Redis và DB đều lỗi → từ chối (fail closed).
- **Mã OTP trong hàng đợi được niêm phong** AES-256-GCM (HKDF từ `OTP_PEPPER`, AAD = challengeId); job không chứa SĐT; job bị xóa khi xong; không gửi mã hết hạn/đã dùng/bị thay thế; không bao giờ ghi `sent` khi chưa được nhà cung cấp xác nhận (BD-28).
- **Chống lockout DoS** bằng khóa theo (tài khoản, IP) + throttle tăng dần cho tài khoản; vẫn giữ brute-force limit; không CAPTCHA trả phí (BD-30).
- **Không có grace period cho refresh token** — phân tích ở THREAT_MODEL §3 (chú thích sau T40) và FRONTEND_API_MAPPING §3.1.
- **Không commit khóa thật.** Khóa JWT/pepper chỉ trong `.env` (gitignore).
- **Migration chỉ tiến, bất biến sau commit** (BD-31).

## 5. Việc cần công khai (trung thực)
1. **Migration `20261204000100_auth_hardening` được sửa tại chỗ trong cùng phase.** Test nâng cấp có dữ liệu `locked` phát hiện `UPDATE` chạy trước khi bỏ CHECK cũ. Migration chưa từng commit hay phát hành, nên đổi thứ tự lệnh; checksum đã được cập nhật trong `_prisma_migrations` của hai DB dev cục bộ (`puso`, `puso_test`). Không reset DB nào; schema thu được giống hệt (`db:drift` sạch). Từ commit này migration thuộc quy tắc bất biến.
2. **Hai lỗi test được sửa ở lượt cuối** (không phải lỗi mã sản phẩm): (a) `auth.spec` "expired OTP" chạy theo thời gian ăn may — nó hết hạn challenge trước khi worker gửi, trong khi worker (đúng thiết kế) hủy gửi; nay đợi mã trước khi làm hết hạn; (b) `testTimeout` của project integration nâng lên 30 s vì các test vòng lặp argon2id và test 300 request/phút vượt mặc định 5 s trên máy chậm.
3. **Jest treo sau khi test xong** trong `startTestApp`: Nest trả về proxy nên gán đè `app.close` không có tác dụng, SMS worker và kết nối Redis không đóng. Đã sửa bằng proxy bao ngoài và chờ `waitUntilReady()` trước khi đóng. Chạy đầy đủ nay thoát sạch, không còn cảnh báo "did not exit".
4. **Trivy lần đầu có phát hiện HIGH/CRITICAL** — toàn bộ 75 phát hiện gói Node nằm ở `npm` đi kèm image Node (không phải `node_modules` của ứng dụng) cùng 25 phát hiện OS. Đã xử lý bằng cách nâng gói OS và gỡ `npm`/`npx`/`corepack` khỏi image runtime (CMD chỉ cần `node`), **không** thêm `.trivyignore`. Quét lại: 0 phát hiện (§6).
5. Gitleaks quét working tree báo 4 mục trong `backend/.env` (file cục bộ, đã gitignore và dockerignore, chưa từng commit); quét lịch sử git: 0 rò rỉ.
6. Docker Desktop hỏng giữa chừng (ổ C: đầy, engine I/O error) và được khởi động lại; DB/Redis chạy lại bình thường, toàn bộ integration chạy lại sau đó.

## 6. Kết quả kiểm chứng thực tế (06/12/2026, máy dev, Node 24 local; image Node 22.21.1)
| Kiểm tra | Kết quả |
|---|---|
| `npm run lint`, `typecheck`, `build` | ✅ sạch |
| Unit (`npm test`) | ✅ **59/59** (3 suite) |
| Integration (`npm run test:int`, `--runInBand`) | ✅ **111/111** (7 suite: auth 36, auth-hardening 31, http 17, database 16, contract 5, migrations 4, shutdown 2); thoát sạch ~77 s |
| Phủ hợp đồng | ✅ teardown toàn cục bắt buộc mỗi operation `x-implemented` có ≥ 1 trao đổi 2xx được validate; mọi trao đổi khác trong suite đều qua validator (vi phạm → test fail) |
| `db:immutable` / `db:status` / `db:drift` | ✅ 3 migration cũ không đổi / up to date / không lệch |
| Migration: DB trống, nâng cấp có dữ liệu, backup/restore (`pg_dump -Fc` → `pg_restore` vào DB cô lập) | ✅ 4/4 |
| `npm audit --omit=dev` | ✅ 0 lỗ hổng |
| `npm audit` (tất cả) | ⚠️ 20 moderate, **chỉ ở devDependencies** (Jest → glob/minimatch…); báo cáo, không chặn, không tắt, không `--force` |
| `docker build --target runtime` / `--target migrate` | ✅ |
| Image runtime: không có `prisma`, `effect`, `deepmerge-ts`, `typescript`, `jest`, `npm`; `jose` nạp được | ✅ |
| Trivy (`HIGH,CRITICAL`, `--ignore-unfixed`, cùng tham số workflow) trên `puso-backend:p191` | ✅ **0** phát hiện (OS Debian 12.15: 0; gói Node: 0) |
| Gitleaks (container `zricethezav/gitleaks`) | ✅ lịch sử git: 9 commit, không rò rỉ; working tree: chỉ `backend/.env` cục bộ (§5.5) |
| Đo tác động DB của kiểm tra phiên (`GET /me`, trung vị) | 6 lần chạy test: cache ấm 6,9–12,5 ms; luôn hỏi DB 8,7–13,8 ms; chênh từ −0,5 đến +2,2 ms/request (một lần trên máy bận cho 20,3/18,6 ms). Số đo tương đối trên máy dev, nhiễu theo tải; đo lại ở Phase 30 |
| Test thời gian (chống dò tài khoản) | So trung vị trên loopback, một máy. **Không** chứng minh vắng kênh phụ thời gian qua Internet/dưới tải; SMS bất đồng bộ loại bỏ phần chênh do nhà cung cấp |
| **GitHub Actions** | ❌ **chưa chạy** — chưa push. Trạng thái: *chưa kiểm chứng từ xa* |

## 7. Giới hạn
- CI từ xa chưa chạy; workflow mới chỉ được kiểm bằng chạy tương đương từng bước cục bộ.
- SMS thật chưa có; giao hàng "ít nhất một lần" nên có thể trùng cùng một mã.
- Chưa có thông báo người dùng khi phát hiện tái sử dụng refresh token và chưa phát sự kiện auth qua outbox (M-4 → Phase 24).
- Danh sách mật khẩu phổ biến còn nhỏ, pepper chưa xoay định kỳ, khóa JWT chưa ở KMS.
- Chưa pentest; chưa có PITR/diễn tập RTO–RPO (Phase 31); chưa có endpoint admin cho tạm ngưng tài khoản (mới có `AccountAccessService`).
- Nâng Prisma 7: đã spike, **chưa nâng** (BD-21).
- `E:\scratch_int.log` (ngoài repo) còn sót từ phiên trước, chưa xóa được; không ảnh hưởng.

## 8. Ma trận đóng phát hiện
| Mã | Phát hiện | Trạng thái | Bằng chứng |
|---|---|---|---|
| H-1 | CI chưa từng chạy; gitleaks/Trivy chưa thực thi | 🟡 **Một phần**: đã chạy cục bộ tương đương mọi bước kể cả Gitleaks/Trivy; **GitHub CI chưa chạy** | §6 |
| H-2 | OpenAPI lệch mã; không có contract test | ✅ Đã xử lý (BD-27) | `contract.spec` (unit + integration), validator mọi trao đổi, coverage teardown |
| H-3 | Chưa có phân quyền dữ liệu | ⏭️ Hoãn có chủ đích → Phase 21; không mở endpoint dữ liệu người khác | PHASE_REGISTRY §3 |
| M-1 | Timing oracle do SMS đồng bộ | ✅ SMS qua hàng đợi, kiểm thử nhà cung cấp chậm/lỗi; giới hạn test thời gian đã ghi | `auth-hardening` M-1 |
| M-2 | Tài liệu lệch mã | ✅ 14 tài liệu đồng bộ; audit giữ nguyên | §3 |
| M-3 | Không migration lùi | ✅ Chính sách chỉ tiến, bất biến, test 3 kịch bản, DoD cập nhật, index A17-05 | `MIGRATION_POLICY.md`, `migrations.spec` |
| M-4 | Không thông báo reuse; không outbox event auth | ⏭️ Hoãn → Phase 24 (cần notifications) | PHASE_REGISTRY §3 |
| M-5 | Refresh đa tab | ✅ Yêu cầu frontend ghi tài liệu (single-flight, cross-tab, logout sync, retry an toàn); không grace period | FRONTEND_API_MAPPING §3.1, THREAT_MODEL |
| M-6 | Link OTP login không có API | ✅ `POST /auth/otp/login/start`; không bypass tạm ngưng | `auth-hardening` M-6 |
| M-7 | Guard không kiểm trạng thái; không giao diện công khai | ✅ `AccountAccessService`, `SessionState`, tạm ngưng/xóa mất token ngay, đo tác động DB | `auth-hardening` M-7 |
| M-8 | Cảnh báo Prisma 6 | ✅ prod audit = 0 qua `overrides` + image sạch; Prisma 7 đã spike, chưa nâng; moderate dev báo cáo, không tắt | BD-21 |
| M-9 | JWS tự cài; không runbook xoay khóa | ✅ `jose` + runbook; khóa chưa ở KMS (Phase 31) | `jwt-key-rotation.md`, unit |
| M-10 | Lockout DoS | ✅ Khóa theo (tài khoản, IP) + throttle tăng dần; audit đổi mật khẩu sai đúng ngữ nghĩa; không CAPTCHA | `auth-hardening` M-10 |
| M-11 | Không nghiệm thu giữa phase | ✅ PHASE_REGISTRY (trạng thái, phụ thuộc, "chờ phê duyệt") + dừng sau 19.1 chờ duyệt | Registry |
| A17-05 | Thiếu index FK | ✅ | migration + test |
| A17-03 | DDL lệch | ✅ ghi trong DATABASE_DESIGN §3.1 | tài liệu |
| A16-05 | Cấu trúc thư mục module | ⏭️ Chấp nhận cấu trúc phẳng, không refactor (yêu cầu 19.1); MODULE_DESIGN sửa | tài liệu |
| B18-08 | Pipe validate gắn từng route | ✅ test route: mọi route có body dùng đúng schema của spec | `contract.spec` |
| B18-16 | CORS toàn cục | ✅ Quyết định ghi lại | SECURITY §1.6 |
| B18-18 | Graceful shutdown chưa test | ✅ | `shutdown.spec` |
| B18-26 | README, Docker Desktop | ✅ | `backend/README.md` |
| C19-30 | Mã chết `sessionForRefreshToken` | ✅ đã xóa | git diff |
| C19-41 | 300/user/phút chưa có test | ✅ | `auth-hardening` |
| C19-43 | Kiểm route public | ✅ `@Public` ↔ `security: []` | `contract.spec` |
| C19-51 | Audit đổi mật khẩu sai | ✅ `auth.password.change_failed`, actor `user` | test |
| G2 | Sửa migration đã áp dụng | ✅ chính sách bất biến + `db:immutable`; ngoại lệ ở §5.1 được công khai | MIGRATION_POLICY |
| Low | Pepper chưa xoay; danh sách mật khẩu nhỏ | ❌ Chưa làm (ngoài phạm vi) | §7 |

## 9. Phạm vi chính xác của Phase 20 (chờ phê duyệt — chưa bắt đầu)
Theo `BACKEND_IMPLEMENTATION_PLAN.md` Phase 20 (không đổi số, không mở rộng):
- Module `identity`, `health-profile`, `consent`, `audit` (phần đọc; ghi audit đã có từ Phase 19): `PATCH /me`, `/me/health-profile`, `/me/medical-history`, `/me/consents*`, `/me/access-log`.
- Yêu cầu xóa tài khoản `/me/deletion-request` dựa trên `AccountAccessService.setAccountStatus('deletion_pending')`.
- Tiêu chí: dữ liệu màn 02c–02f lưu/đọc lại đúng; audit không sửa/xóa được; PATCH chỉ trường cho phép (chống mass assignment).
- Chặn ngoài: văn bản đồng thuận thật (pháp lý L1), quy trình xóa dữ liệu trong backup.
- **Không** gồm: phân quyền gia đình (Phase 21), dữ liệu sức khỏe (Phase 22), SMS thật, AI, thiết bị.
