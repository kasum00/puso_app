# SECURITY & PRIVACY ARCHITECTURE (Phase 16)

> Thiết kế, chưa triển khai, chưa kiểm thử xâm nhập. **Không tuyên bố tuân thủ** pháp luật hay tiêu chuẩn nào; §10 liệt kê những gì phải được chuyên gia pháp lý/bảo mật đánh giá trước khi vận hành thật.
> Rủi ro chi tiết: `THREAT_MODEL.md`. Phân quyền: `AUTHORIZATION_MATRIX.md`.

## 1. Xác thực

### 1.1 Đăng ký, OTP, đăng nhập

| Hạng mục | Thiết kế |
|---|---|
| Định danh | Số điện thoại E.164 (bắt buộc), email tùy chọn. Social login / passwordless (DOCX II.1.1 [UX+]) **hoãn** |
| Đăng ký | `POST /auth/register {fullName, phone, password}` → luôn `202 {challengeId, expiresAt, resendAfter}` kể cả khi số đã tồn tại (chống dò tài khoản); nếu đã tồn tại, SMS nói "số này đã có tài khoản" thay vì mã |
| OTP | 6 chữ số từ CSPRNG; lưu `HMAC-SHA256(code, OTP_PEPPER)`; hết hạn 5 phút; tối đa 5 lần nhập sai/challenge; gửi lại sau 60 s; mỗi challenge một mục đích (`register/login/recovery/phone_change`) |
| Môi trường dev | `SmsSender` giả ghi mã ra log **chỉ khi** `NODE_ENV=development`; staging/production từ chối khởi động khi chưa có nhà cung cấp thật (BD-26 — phương án "danh sách số thử nghiệm" không dùng); mã demo `123456` của frontend **không** tồn tại trên backend; không có mã OTP dùng chung hay đường vòng xác thực nào |
| Mật khẩu | ≥ 8 ký tự, ≤ 128, chặn mật khẩu phổ biến (danh sách cục bộ), không quy tắc ký tự bắt buộc (theo NIST SP 800-63B). Frontend hiện chấp nhận ≥ 6 → sửa khi tích hợp |
| Băm | **argon2id** (m = 19 MiB, t = 2, p = 1 — mức tối thiểu khuyến nghị OWASP), rehash khi đổi tham số |
| Đăng nhập | `POST /auth/login {login, password}` → lỗi chung `INVALID_CREDENTIALS` (không phân biệt sai số/sai mật khẩu); thời gian phản hồi hằng định (băm giả khi không có user). Đăng nhập bằng OTP (19.1): `POST /auth/otp/login/start {phone}` → `POST /auth/otp/verify` — luôn 202, challenge mồi cho số không đủ điều kiện |

### 1.2 Token và phiên

| Hạng mục | Thiết kế |
|---|---|
| Access token | JWT ký **EdDSA (Ed25519)**, TTL **10 phút**; claims `iss`, `aud=puso-api`, `sub`, `sid`, `role`, `iat`, `exp`, `jti`; header `kid` để xoay khóa |
| Refresh token | Opaque 256-bit; DB lưu SHA-256; TTL trượt 30 ngày, tuổi phiên tối đa tuyệt đối 30 ngày (sau đó đăng nhập lại) |
| Rotation | Mỗi lần refresh: token cũ `used_at`, phát token mới `replaced_by`. **Token đã dùng xuất hiện lại → reuse detection: thu hồi cả phiên**, audit `auth.refresh_token.reuse_detected`, thông báo người dùng |
| Khóa dẫn xuất kế nhiệm refresh (Phase 30, BD-87) | `REFRESH_DERIVATION_KEY` (≥ 32 ký tự) tách khỏi `OTP_PEPPER`/`LOG_HASH_PEPPER`; bắt buộc ở staging/production; dev/test mặc định dùng `OTP_PEPPER` |
| Phục hồi sau mất phản hồi (BD-85) | Token **liền trước** được chấp nhận lại tối đa `REFRESH_GRACE_SECONDS` (mặc định 3; 0 = tắt) sau lần xoay, chỉ khi phiên còn sống và kế nhiệm chưa dùng; trả lại **đúng cùng kế nhiệm** (HMAC dẫn xuất từ băm token trước, không lưu plaintext), không xoay thêm, không gia hạn. Ngoài cửa sổ hoặc token cũ hơn = reuse. Rủi ro phát lại còn lại: xem BD-85 |
| Lưu trữ phía client (web hiện tại) | Refresh token trong cookie `__Host-puso_rt` — `HttpOnly; Secure; SameSite=Strict; Path=/` *(prefix `__Host-` buộc Path=/ — endpoint refresh chỉ chấp nhận cookie này)*; access token chỉ trong bộ nhớ (không localStorage/sessionStorage) |
| Native app (tương lai) | Keychain/Keystore; refresh qua body; gắn với `client_label` |
| Thu hồi phiên | `auth_sessions.revoked_at` (nguồn sự thật) + `SessionState` trong Redis kiểm tra ở mỗi request → access token của phiên bị thu hồi hoặc của tài khoản không còn `active` hết hiệu lực ngay (chi tiết §1.5) |
| Đăng xuất | `POST /auth/logout` thu hồi phiên hiện tại + xóa cookie; client `qc.clear()` + xóa chat (đã có) |
| Đăng xuất mọi thiết bị | `POST /auth/sessions/revoke-others` (DOCX II.1.1 [UX+]) |
| Timeout không hoạt động | Phiên hết hạn nếu không refresh trong 30 ngày; app native có thể thêm khóa sinh trắc/PIN (DOCX LIX) |
| Đổi mật khẩu / khôi phục | Thu hồi mọi phiên khác |

### 1.3 Khôi phục tài khoản
`POST /auth/recovery/start {phone}` (luôn 202) → OTP `recovery` → `POST /auth/recovery/complete {challengeId, code, newPassword}` → thu hồi mọi phiên. Mất số điện thoại: quy trình hỗ trợ thủ công có xác minh danh tính — **chưa thiết kế [CẦN XÁC NHẬN]**. Không dùng câu hỏi bí mật.

### 1.4 Authentication Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  actor U as Người dùng
  participant APP as App (web)
  participant API as API /auth
  participant R as Redis (rate limit)
  participant DB as PostgreSQL
  participant SMS as SMS provider (EXT)
  U->>APP: Họ tên, SĐT, mật khẩu (02a)
  APP->>API: POST /auth/register
  API->>R: rate limit (SĐT, IP)
  API->>DB: user pending_verification (argon2id) + otp_challenge (HMAC)
  API->>SMS: gửi mã (hàng đợi, retry)
  API-->>APP: 202 {challengeId, expiresAt}
  U->>APP: Nhập mã (02b)
  APP->>API: POST /auth/otp/verify {challengeId, code}
  API->>DB: so khớp HMAC, attempts<5, chưa hết hạn → users.status=active
  API->>DB: tạo auth_session + refresh_token(hash)
  API-->>APP: 200 {accessToken, expiresIn, user} + Set-Cookie __Host-puso_rt
  Note over APP: access token chỉ giữ trong bộ nhớ
  APP->>API: GET /me (Authorization: Bearer)
  API->>R: sid bị thu hồi?
  API-->>APP: 200
  Note over APP,API: 10 phút sau, access token hết hạn
  APP->>API: POST /auth/refresh (cookie, header X-Requested-With)
  API->>DB: token_hash hợp lệ, chưa dùng → used_at · tạo token mới
  API-->>APP: 200 {accessToken} + Set-Cookie (token mới)
  alt Token cũ bị dùng lại (bị đánh cắp)
    APP->>API: POST /auth/refresh (token đã dùng)
    API->>DB: phát hiện reuse → revoke session, audit
    API->>R: thêm sid vào revoked
    API-->>APP: 401 SESSION_REVOKED → về /welcome
  end
```

### 1.5 Trạng thái phiên, Redis và SMS bất đồng bộ (Phase 19.1)

| Hạng mục | Hành vi đã triển khai và kiểm thử |
|---|---|
| Nguồn sự thật | PostgreSQL: `auth_sessions.revoked_at/expires_at` và `users.status`. Redis chỉ là cache + đánh dấu thu hồi |
| Kiểm tra mỗi request | `sess_revoked:<sid>` có → 401 `SESSION_REVOKED`; `sess_ok:<sid>` (30 s) có → cho qua; không có → truy vấn DB (phiên còn hiệu lực **và** user `active`) rồi đặt `sess_ok` |
| Thu hồi | Đánh dấu Redis trước transaction (đóng cửa sổ đua với cache `sess_ok`), commit DB, đánh dấu lại; transaction lỗi → gỡ đánh dấu. Tạm ngưng/xóa tài khoản thu hồi mọi phiên trong cùng transaction với đổi trạng thái |
| Mất dữ liệu Redis (flush, failover) | Mọi kiểm tra rơi về DB; phiên đã thu hồi vẫn bị từ chối (test `cache loss`) |
| Redis không trả lời | Guard hỏi DB; DB cũng lỗi → từ chối (fail closed). Rate limiter lỗi → 503, không bỏ qua giới hạn |
| Thu hồi trực tiếp trong DB (vận hành) | Có hiệu lực tối đa sau 30 s (TTL `sess_ok`) — test xác nhận |
| Chi phí đo được | Trung vị `GET /me` ≈10,2 ms (cache ấm) vs ≈10,7 ms (luôn hỏi DB) trên máy dev — số tương đối, đo lại ở Phase 30 |
| SMS | Hàng đợi `sms-delivery`; job không chứa SĐT, mã OTP niêm phong AES-256-GCM (BD-28); không gửi mã đã hết hạn/đã dùng/bị thay thế; `sent` chỉ khi nhà cung cấp xác nhận; giao ít nhất một lần |
| Giới hạn của test thời gian | Test chống dò tài khoản so trung vị thời gian phản hồi (tỉ lệ 0,5–2) trên một máy, mạng loopback. Không chứng minh được không có kênh phụ thời gian qua Internet, dưới tải hay qua hàng đợi; SMS bất đồng bộ loại bỏ khác biệt do nhà cung cấp, nhưng khác biệt nhỏ (vd. một truy vấn DB) vẫn có thể đo được bằng thống kê với nhiều mẫu. Đánh giá lại ở Phase 30 |

### 1.6 CORS và cookie
- `enableCors` chỉ trả header CORS khi `Origin` **khớp chính xác** `APP_ORIGIN`; origin khác không nhận header nào. `credentials: true` là cần thiết vì `/auth/refresh` và `/auth/logout` dùng cookie `__Host-puso_rt` khi frontend và API khác origin; rủi ro được giới hạn bởi: khớp origin chính xác (không wildcard, không regex), cookie `SameSite=Strict`, header `X-Requested-With: puso` bắt buộc (buộc preflight), và kiểm tra `Origin` ở refresh. Nếu triển khai frontend và API cùng origin (reverse proxy), có thể tắt CORS hoàn toàn.
- Header được phép/hiển thị: cố định trong `src/bootstrap.ts` (`Authorization`, `Content-Type`, `Idempotency-Key`, `X-Requested-With`, `X-Request-Id`; hiển thị `X-Request-Id`, `Retry-After`, `Idempotent-Replayed`).

### 1.7 Dữ liệu cá nhân và yêu cầu xóa tài khoản (Phase 20)
- **Mass assignment:** `PATCH /me` và các `PUT` dùng schema zod `strict` với danh sách trường cho phép; `role`, `status`, `id`, `phone`, `passwordHash`, `phoneVerifiedAt`, mọi mốc thời gian bảo mật bị từ chối bằng 422 và có test. Đổi số điện thoại đã xác minh **không** có đường tắt (cần quy trình xác minh riêng, chưa có).
- **Chủ thể** luôn là `principal.userId`; không có tham số định danh người khác. Đọc của người khác là Phase 21.
- **Xóa tài khoản:** cần mật khẩu hiện tại (xác nhận gần đây); giao dịch duy nhất ghi yêu cầu + `deletion_pending` + thu hồi mọi phiên; token access/refresh cũ bị từ chối kể cả khi Redis mất dữ liệu (PostgreSQL là nguồn sự thật, BD-29). Chỉ *yêu cầu* và *ngắt truy cập* được triển khai; xóa thật, hủy yêu cầu, thời hạn lưu giữ và bản sao lưu chưa (BD-33).
- **Đồng thuận:** sổ chỉ-thêm, theo mục đích, có phiên bản văn bản (BD-34). Văn bản version 0 là bản nháp, bị chặn khi cấp ở staging/production.
- **Audit:** chi tiết chỉ chứa tên trường/mã/số lượng, không giá trị (`AuditService` từ chối khóa nhạy cảm). `GET /me/access-log` chỉ trả phép chiếu hẹp (BD-36). Phản hồi `/api/v1/*` đều `Cache-Control: no-store`.
- **Chưa xác minh:** email được lưu **chưa xác minh** và dùng làm định danh đăng nhập thứ hai — một người dùng có thể "chiếm" một email chưa ai dùng; xác minh email thuộc phase sau. Lỗi 409 khi email đã tồn tại cho phép người đã đăng nhập dò email (giảm thiểu: cần tài khoản đã xác minh SĐT; chưa có rate limit riêng).

## 2. Rate limiting (Redis, sliding window)

| Điểm | Giới hạn đề xuất |
|---|---|
| Gửi OTP | 3 / SĐT / 15 phút; 10 / SĐT / ngày; 20 / IP / giờ |
| Nhập OTP | 5 lần / challenge (rồi hủy challenge) |
| Đăng nhập thất bại (19.1, BD-30) | 5 / (tài khoản, IP) / 15 phút → khóa cặp đó 15 phút; 20 / tài khoản (mọi IP) / 60 phút → throttle tăng dần 5/15/30/60 phút; 30 / IP / 15 phút. SMS báo khóa ≤ 1/giờ. Đăng nhập OTP không bị throttle mật khẩu chặn |
| Đổi mật khẩu sai | 5 / người dùng / 15 phút → 429; không khóa đăng nhập |
| Xác nhận mật khẩu cho thao tác nguy hiểm (Phase 20: yêu cầu xóa tài khoản) | 5 sai / người dùng / 15 phút → 429 (`reauth_fail`, bucket riêng); audit `auth.reauth.failed` |
| Refresh | 30 / phiên / phút |
| API chung | 300 request / người dùng / phút; 60 / IP / phút cho endpoint công khai |
| Ingestion | 60 lô / thiết bị / phút; lô ≤ 500 bản ghi, ≤ 1 MB |
| Nhắc đo (nudge) | 3 / cặp người / ngày |
| AI assistant | 30 tin nhắn / người / giờ (chi phí + lạm dụng) |
| Tải tệp | 20 / người / giờ; ≤ 15 MB/tệp |

Vượt giới hạn → `429` + `Retry-After`. Đây là tham số vận hành, điều chỉnh theo số liệu thật.

## 3. Mã hóa

| Lớp | Thiết kế |
|---|---|
| Đường truyền | TLS 1.2+ (ưu tiên 1.3) ở mọi điểm vào; HSTS `max-age=31536000; includeSubDomains`; kết nối API→PostgreSQL/Redis/S3 cũng dùng TLS ở staging/prod |
| Lưu trữ — database | Mã hóa volume/storage của dịch vụ DB (AES-256) + backup mã hóa. **Không** mã hóa từng cột số đo (cần truy vấn/tổng hợp); bảo vệ bằng phân quyền + audit |
| Lưu trữ — cột đặc biệt | Mã hóa phong bì (AES-256-GCM, khóa dữ liệu bọc bởi KMS) cho: `push_tokens.token_encrypted`, khóa bí mật thiết bị (nếu có) |
| Lưu trữ — tệp | S3 SSE (KMS) + bucket private; tên object ngẫu nhiên, không PII |
| Hash định danh trong log | `ip_hash`, số điện thoại trong log = HMAC với pepper riêng, xoay theo năm |

## 4. Quản lý bí mật

- Không có bí mật trong repo. `.env.example` chỉ chứa tên biến và giá trị giả cho dev; `.env` bị `.gitignore`.
- Staging/prod: biến môi trường được bơm từ secret manager của nền tảng triển khai (chưa chọn nhà cung cấp — DEPLOYMENT_ARCHITECTURE §4).
- Bí mật: `JWT_SIGNING_KEYS` (JWK set, có `kid`), `OTP_PEPPER`, `LOG_HASH_PEPPER`, `DATABASE_URL` (role `puso_app`), `MIGRATION_DATABASE_URL` (role `puso_migrator`, chỉ CI), `REDIS_URL`, `S3_*`, `SMS_API_KEY`, `LLM_API_KEY` (sau này).
- Xoay khóa ký JWT mỗi 90 ngày: thêm khóa mới (ký), giữ khóa cũ (chỉ xác minh) ≥ TTL access token.
- Cấu hình được kiểm tra bằng zod khi khởi động; thiếu biến → không khởi động.

## 5. Audit logging
- Bảng `audit_logs` append-only (trigger + quyền DB chỉ INSERT/SELECT), partition theo tháng.
- Danh mục hành động bắt buộc: AUTHORIZATION_MATRIX §8.
- **Không** ghi giá trị sức khỏe, mật khẩu, OTP, token vào audit hay log ứng dụng.
- Người dùng xem được ai đã truy cập dữ liệu của mình (`GET /me/access-log`, màn 21b) — DOCX LIII.
- Log ứng dụng (pino JSON) có redaction: `req.headers.authorization`, `cookie`, `*.password`, `*.code`, `*.value`, `*.value2`, `*.note`, `*.phone*`, body của mọi route `/members/*`, `/ingest/*`, `/ai/*`.

## 6. Tối thiểu hóa & lưu giữ dữ liệu
- Thu thập theo mục đích có đồng thuận riêng (không "accept all" — DOCX II.1.3).
- Vị trí chỉ thu khi kích hoạt SOS và có consent `emergency_location`; không lưu vị trí khi tìm bệnh viện (tọa độ chỉ dùng trong request).
- Thông báo lưu template + params thay vì văn bản tự do; nội dung đẩy qua push/SMS **không chứa giá trị đo** ("Bố có cảnh báo mới — mở PUSO để xem").
- Log ứng dụng giữ 30 ngày; audit theo DATABASE_DESIGN §5.
- Báo cáo chia sẻ là snapshot có hạn ≤ 90 ngày, thu hồi được.
- Ẩn danh hóa khi xóa tài khoản (phone → hash, tên → "Người dùng đã xóa") sau thời gian chờ.

## 7. Truy cập tệp an toàn
1. Client xin upload: `POST /members/{id}/records/uploads {fileName, mime, size}` → kiểm tra quyền `records` (write), mime ∈ {`application/pdf`, `image/jpeg`, `image/png`} (UI 18b: JPG, PNG, PDF), size ≤ 15 MB → trả presigned PUT (5 phút, đúng `Content-Type` + `Content-Length`).
2. Client tải trực tiếp lên S3/MinIO; gọi `POST /members/{id}/records` với `fileId`.
3. Worker: kiểm tra magic bytes khớp mime, SHA-256, quét ClamAV → `clean | infected | failed`. Ảnh: loại bỏ metadata EXIF (có thể chứa GPS).
4. Đọc: `GET /records/{id}/file` kiểm tra quyền mỗi lần, chỉ khi `clean`, trả presigned GET 60 s với `Content-Disposition: attachment`.
5. Bucket không public, không liệt kê; CORS chỉ origin app.

## 8. Sao lưu và khôi phục
- PostgreSQL: snapshot hằng ngày + WAL archiving cho **PITR** (mục tiêu RPO ≤ 15 phút, RTO ≤ 4 giờ — mục tiêu đề xuất, cần xác nhận theo cam kết dịch vụ).
- Giữ backup 35 ngày; một bản hằng tháng giữ 12 tháng; mã hóa; lưu ở vị trí/tài khoản tách biệt.
- Object storage: versioning + replication (prod).
- **Diễn tập khôi phục** hằng quý trên staging (Phase 31 có tiêu chí chấp nhận).
- Phase 19.1: chính sách migration chỉ tiến + quy trình backup/restore logic (`pg_dump -Fc`/`pg_restore`) đã có test tự động trên DB cô lập — `MIGRATION_POLICY.md`. PITR chưa có.
- Xóa dữ liệu theo yêu cầu phải tính tới backup: dữ liệu đã xóa sẽ hết hạn khỏi backup theo chu kỳ giữ; ghi rõ trong chính sách quyền riêng tư **[CẦN XÁC NHẬN pháp lý]**.

## 9. Ứng phó sự cố (khung)
| Bước | Nội dung |
|---|---|
| Phát hiện | Cảnh báo: tỉ lệ 401/403 bất thường, refresh reuse, đọc dữ liệu hàng loạt của một actor, lỗi ingestion tăng, truy cập DB ngoài giờ |
| Phân loại | Mức 1 (lộ dữ liệu sức khỏe/khóa) → Mức 3 (lỗi không lộ dữ liệu) |
| Ngăn chặn | Thu hồi phiên/khóa tài khoản, xoay khóa JWT/pepper, chặn IP, tắt tính năng bằng feature flag |
| Điều tra | Audit log + log ứng dụng theo `request_id`; giữ bằng chứng |
| Thông báo | Người dùng bị ảnh hưởng và cơ quan có thẩm quyền theo thời hạn luật định **[CẦN XÁC NHẬN: thời hạn thông báo vi phạm dữ liệu cá nhân theo quy định hiện hành]** |
| Khắc phục & rút kinh nghiệm | Postmortem không đổ lỗi, test hồi quy |

Runbook chi tiết và người trực là việc của Phase 31.

## 10. Yêu cầu pháp lý cần chuyên gia xác minh trước khi triển khai thật tại Việt Nam

> Đây là **danh sách việc cần kiểm tra**, không phải ý kiến pháp lý. Số hiệu và hiệu lực văn bản phải được kiểm chứng tại thời điểm triển khai; có thể đã có văn bản thay thế/hướng dẫn mới.

| # | Lĩnh vực | Văn bản cần rà soát (tham chiếu) | Câu hỏi cho chuyên gia |
|---|---|---|---|
| L1 | Bảo vệ dữ liệu cá nhân | Nghị định 13/2023/NĐ-CP; Luật Bảo vệ dữ liệu cá nhân 2025 và văn bản hướng dẫn | Dữ liệu sức khỏe là dữ liệu nhạy cảm: điều kiện đồng thuận, hồ sơ đánh giá tác động xử lý, nghĩa vụ thông báo vi phạm, quyền rút đồng thuận/xóa, đồng thuận thay cho người cao tuổi |
| L2 | An ninh mạng, lưu trữ dữ liệu | Luật An ninh mạng 2018; Nghị định 53/2022/NĐ-CP | PUSO có thuộc diện phải lưu trữ dữ liệu tại Việt Nam không; ảnh hưởng tới lựa chọn cloud/LLM nước ngoài |
| L3 | Chuyển dữ liệu ra nước ngoài | Như L1 | Dùng nhà cung cấp LLM/SMS/push ở nước ngoài có phải lập hồ sơ chuyển dữ liệu không |
| L4 | Trang thiết bị y tế / phần mềm y tế | Nghị định 98/2021/NĐ-CP và các văn bản sửa đổi | PUSO Watch và tính năng đánh giá nguy cơ đột quỵ có bị phân loại là trang thiết bị y tế (kể cả phần mềm) không; yêu cầu đăng ký lưu hành |
| L5 | Khám chữa bệnh, hồ sơ bệnh án | Luật Khám bệnh, chữa bệnh 2023; quy định của Bộ Y tế về hồ sơ bệnh án điện tử | Khi hiển thị/lưu kết quả từ bệnh viện, PUSO có nghĩa vụ lưu giữ nào; thời hạn lưu giữ |
| L6 | Giao dịch điện tử | Luật Giao dịch điện tử 2023 | Giá trị pháp lý của đồng thuận điện tử, nhật ký đồng thuận |
| L7 | Tin nhắn OTP/thương hiệu | Quy định chống tin nhắn rác và tin nhắn thương hiệu | Điều kiện gửi OTP/SMS mời qua brandname |
| L8 | Người tiêu dùng, thanh toán | Luật Bảo vệ quyền lợi người tiêu dùng 2023 | Khi triển khai gói dịch vụ (màn 24) |
| L9 | Cấp cứu | Quy định về cấp cứu ngoại viện, đối tác 115 | Điều kiện tích hợp điều phối cấp cứu (hiện không triển khai) |

Tiêu chuẩn tham chiếu kỹ thuật (không tuyên bố tuân thủ): OWASP ASVS 4.0 mức 2 làm checklist kiểm thử; OWASP API Security Top 10 (2023); ISO/IEC 27001 / HIPAA chỉ làm tham khảo thực hành tốt.

## Phase 21 — kiểm soát truy cập (đã triển khai)
PDP tập trung, mặc định từ chối, PostgreSQL là nguồn sự thật, không quyền trong JWT, không cache quyết định, thất bại thì từ chối (`ACCESS_CONTROL.md`; BD-39…BD-42). Đồng thuận là điều kiện cần, không phải quyền; grant không vượt đồng thuận/trạng thái tài khoản. Audit chiều đọc chéo không chứa giá trị sức khỏe, có giới hạn khuếch đại. Email chưa xác minh không là định danh (BD-37). Image: nâng cấp OS, bỏ npm/npx/corepack, bỏ setuid/setgid; **17 phát hiện HIGH/CRITICAL OS còn lại — chặn production** (`PHASE_21_REPORT.md` §9). Không tuyên bố image sạch lỗ hổng.

## Phase 22 — dữ liệu sức khỏe (đã triển khai)

- **Phân quyền & audit:** mọi đọc/ghi qua `AccessPolicy`; audit chỉ ghi định danh/metric/số lượng, **không** giá trị đo (có test cấu trúc); ghi từ chối bền vững kể cả khi giao dịch rollback; tần suất bị chặn (1/5 phút/(actor,subject,scope)).
- **Nguồn gốc không tin client:** `source`, `verification`, `quality` (nhập tay), `createdBy`, `subject` do kênh/server quyết định; schema zod strict từ chối trường lạ (422). Manual không bao giờ hiển thị là thiết bị/đã xác minh (CHECK ở DB).
- **Ingest:** không có endpoint không xác thực; không mạo danh thiết bị — chưa có danh tính thiết bị nên mặc định `403`; chế độ fixture bị `env.ts` **từ chối ở staging/production**; lô ≤ 500 bản ghi (413), rate limit 60 lô/phút/người dùng, idempotency theo lô + bản ghi, từ chối theo bản ghi **không** làm lộ giá trị.
- **Toàn vẹn:** không `DELETE` cứng (role app không có quyền); sửa/xóa lưu `measurement_revisions`; CHECK ràng buộc NaN/BP/provenance; transaction nguyên tử cho lô; khóa tư vấn chống đua rollup.
- **Dữ liệu dẫn xuất tin cậy được:** rollup tính lại từ số đo thô; worker idempotent; không thêm hạ tầng/cache.
- **Chưa làm / còn lại:** chính sách lưu giữ & xóa (pháp lý); mã hóa mức cột cho dữ liệu sức khỏe (chưa quyết định); danh tính thiết bị (Phase 23); quét tải/độ bền (Phase 30).

## Phase 24 — cảnh báo, thông báo, SOS (đã triển khai)

- **Không tuyên bố điều chưa xảy ra:** `dispatchStatus` hằng `not_supported`; mẫu SOS ghi "PUSO không tự gọi cấp cứu"; kênh SMS/push không có nhà cung cấp → `not_supported`/`failed` chứ không `sent`; liên hệ ngoài PUSO không thể báo → timeline `contact_notify_failed (sms_not_supported)`; không trạng thái `delivered`. Adapter SMS `log` vẫn bị cấm ở staging/production (BD-26) và không bao giờ được dùng làm bằng chứng đã gửi.
- **PHI tối thiểu:** thông báo không lưu văn bản, giá trị đo, tọa độ hay số điện thoại; văn bản dựng lúc đọc theo mẫu, quyền kiểm lại lúc đọc. Payload outbox chỉ có id (bộ lọc khóa cấm `value|note|text|body|phone|email|lat|lng|name|token…`). Tọa độ và ghi chú kết thúc SOS không vào audit/log; `lastErrorCode` của kênh chỉ là tên lớp lỗi.
- **Vị trí:** theo đồng thuận `emergency_location` (không có ⇒ không lưu); rút đồng thuận xóa tọa độ trong cùng giao dịch; không theo dõi liên tục; xóa sau 30 ngày kể từ khi kết thúc. Người chỉ-liên-hệ không bao giờ thấy vị trí.
- **Đồng thời và exactly-once:** partial unique index (một SOS mở/người, một cảnh báo mở/điều kiện), `UNIQUE(recipient, source_key)`, khóa hàng sự kiện + một giao dịch trong worker ⇒ redelivery/crash/hai worker không tạo bản sao và không để dở dang.
- **Cô lập ưu tiên:** hàng đợi + worker riêng cho `emergency.*`, relay nhận hàng khẩn trước; giám sát tuổi job/outbox (BD-55). Không cam kết SLA.
- **Không oracle tài khoản:** `linkedUserId` không hợp lệ (không tồn tại/lạ/không hoạt động) trả cùng một lỗi; id sự kiện/cảnh báo/thông báo của người khác → 404.
- **Thông báo bảo mật:** tái sử dụng refresh token → một thông báo `security.refresh_reuse` tới chủ tài khoản, không chứa token/phiên (BD-56, đóng M-4 của Phase 19).
- **Còn lại / chặn production:** không có nhà cung cấp SMS/push nên **không có kênh ngoài**; SOS chỉ tới người đang mở ứng dụng PUSO (poll hộp thư) — thiếu push thì người nhận có thể không biết kịp; không có dịch vụ điều phối; quy tắc cảnh báo chưa được duyệt; chưa có cảnh báo/ngưỡng giám sát vận hành (Phase 31); 17 phát hiện OS của image nền vẫn mở.

## Phase 25 — tệp, hồ sơ và thuốc (đã triển khai)
- **Tải lên:** bucket riêng tư; presigned PUT ràng buộc `Content-Type` + `Content-Length`, hết hạn 300 s; khóa do server sinh (`quarantine/<uuid>`), tên tệp người dùng chỉ để hiển thị; ≤15 MiB, chỉ PDF/JPEG/PNG; 20 upload chưa hoàn tất/giờ/người.
- **Cách ly + quét (fail-closed):** tệp chỉ phục vụ khi `scan_status = clean` (DB CHECK). ClamAV `clamd` cục bộ **chạy trước** mọi phân tích khác; sau đó magic bytes ↔ MIME, cấu trúc ảnh, gỡ EXIF/XMP, ghi `clean/`. Scanner/storage hỏng, kết quả lạ, worker chết ⇒ không bao giờ `clean` (retry rồi `failed`). EICAR (toàn tệp) được kiểm chứng thực tế bị chặn; EICAR nhúng trong PDF **không** bị ClamAV nhận diện (hạn chế đã biết). Nhãn `clean` ≠ an toàn tuyệt đối; PDF giữ nguyên nội dung (chỉ tải dạng attachment).
- **Tải xuống:** `AccessPolicy` (scope `records`) tính lại **mỗi lần** xin URL; presigned GET 60 s, `Content-Disposition: attachment`. **Rủi ro còn lại:** URL đã cấp không thể thu hồi (≤60 s); phương án proxy đã đánh giá, chưa chọn (BD-59). URL/khóa/tên tệp không vào log/audit.
- **Quyền:** chỉ chủ ghi; grant `records`/`meds` chỉ đọc; id người khác ≡ không tồn tại (404). Audit chỉ-thêm không chứa tên thuốc, liều, tên tệp, tiêu đề hay nội dung.
- **Giám sát còn thiếu (Phase 31):** tuổi chữ ký ClamAV, độ trễ hàng đợi quét, dung lượng bucket, quét lại khi có chữ ký mới. SSE/versioning/lifecycle bucket phụ thuộc nhà cung cấp.

## Phase 26 — báo cáo, link chia sẻ, fixture
- Snapshot báo cáo **không vượt quyền đã thu hồi**: lọc lại từng mục theo quyền hiện tại của chủ ở mọi lần đọc (kể cả qua link). Link: token 256-bit, chỉ lưu SHA-256, trả một lần, không vào log/audit, không qua sổ idempotency; 404 không phân biệt "không có/thu hồi"; 410 khi hết hạn; rate limit theo IP; `no-store`.
- Fixture giả lập bị loại khỏi mọi truy vấn khi `CATALOG_FIXTURE_MODE=false` và kiểm tra môi trường từ chối bật ở staging/production.
- `puso_app` không có DELETE trên bảng Phase 26 và chỉ SELECT/INSERT trên `health_reports`.

## Phase 27 — trợ lý AI
Ngữ cảnh tối thiểu + kiểm lại quyền/consent trước và sau khi gọi mô hình; tin người dùng luôn là lượt riêng (chống nhồi lệnh vào system prompt/ngữ cảnh); đầu ra qua deny-list + che định danh; không function calling; audit không chứa nội dung; dữ liệu cá nhân không rời tiến trình nếu bộ điều hợp không cục bộ và chưa bật `AI_EXTERNAL_TRANSMISSION_APPROVED`. Bộ điều hợp xác định bị env từ chối ở staging/production.

## Phase 28 — risk engine
Engine ở mạng riêng (URL kiểm `isPrivateHost` trừ khi `AI_EXTERNAL_TRANSMISSION_APPROVED`), service token Bearer, không theo redirect, timeout 5 s, thân phản hồi ≤ 64 KB và kiểm schema nghiêm ngặt. Chỉ đặc trưng có cấu trúc rời tiến trình — không id/tên/SĐT; log chỉ ghi lý do lỗi, không ghi đặc trưng. Kết quả chỉ từ model `approved` (trigger DB). Khung `risk-engine/` từ chối chạy ở production. Token engine thật: quản lý bằng secret manager (Phase 31).
