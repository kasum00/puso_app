# BACKEND DECISIONS (ADR log — Phase 16–17)

Trạng thái: **Đề xuất** = chờ review kiến trúc; **Mở** = cần người có thẩm quyền quyết định. Không quyết định nào ở đây là ý kiến pháp lý hay lâm sàng.

| ID | Quyết định | Trạng thái |
|---|---|---|
| BD-01 | Modular monolith, 2 process (api, worker) | Đề xuất |
| BD-02 | NestJS + TypeScript strict + zod | Đề xuất |
| BD-03 | PostgreSQL 16 là kho dữ liệu duy nhất (kể cả số đo) | Đề xuất |
| BD-04 | Chưa dùng TimescaleDB; partition tháng + bảng rollup | Đề xuất |
| BD-05 | Prisma + SQL thô trong migration | Đề xuất |
| BD-06 | Redis + BullMQ + outbox table | Đề xuất |
| BD-07 | Không dùng Row-Level Security ở MVP | Đề xuất |
| BD-08 | Quan hệ có hướng `care_relationships` thay cho nhóm gia đình | Đề xuất |
| BD-09 | JWT EdDSA 10 phút + refresh opaque rotation trong cookie `__Host-` | Đề xuất |
| BD-10 | 403 `PERMISSION_DENIED` khi có quan hệ thiếu scope; 404 khi không liên quan | Đề xuất |
| BD-11 | Ghi dữ liệu thay người thân cần grant `read_write` | **Mở** |
| BD-12 | Risk trả `not_available` cho tới khi có mô hình được thẩm định | Đề xuất |
| BD-13 | SOS `dispatchStatus=not_supported`; lịch hẹn `pending` khi chưa có HIS | Đề xuất |
| BD-14 | Web Bluetooth hay vỏ native cho PUSO Watch | **Mở** |
| BD-15 | Nhà cung cấp hosting staging/prod | **Mở** (phụ thuộc pháp lý) |
| BD-16 | ~~`openapi.yaml` sinh từ code~~ → thay bằng BD-27 (kiểm thử hợp đồng) | Thay thế (Phase 19.1) |
| BD-17 | Không cache quyết định phân quyền ở MVP | Đề xuất |
| BD-18 | API trả ISO 8601 + mã `snake_case`; định dạng hiển thị ở adapter frontend | Đề xuất |
| BD-19 | Chỉ chủ dữ liệu cấp/thu hồi quyền và trả lời yêu cầu dữ liệu | Đề xuất (đổi hành vi demo) |
| BD-20 | Backend đặt trong `backend/` của repo hiện tại | Đã áp dụng (Phase 18) |
| BD-21 | Giữ Prisma 6.19; `overrides` vá `effect`/`deepmerge-ts`; image runtime không chứa Prisma CLI; Prisma 7 đã spike, chưa nâng | Đã áp dụng (Phase 19.1), xem lại trước Phase 22 |
| BD-22 | Hàm `ensure_monthly_partitions` chạy SECURITY DEFINER để worker (không có DDL) tạo partition | Đã áp dụng (Phase 18) |
| BD-23 | JWT EdDSA qua thư viện `jose`; khóa qua biến môi trường dạng JWK set, chưa mở endpoint JWKS công khai | Đã áp dụng (Phase 19, đổi sang `jose` ở 19.1) |
| BD-24 | Chống dò tài khoản: luôn 202 cùng hình dạng; challenge mồi; kết quả gửi SMS chỉ ghi ở DB, không trả về client | Đã áp dụng (Phase 19) |
| BD-25 | `audit_logs` + `AuditService` đưa lên Phase 19 (cần cho sự kiện auth) | Đã áp dụng (Phase 19) |
| BD-26 | Chưa có nhà cung cấp SMS → staging/production **từ chối khởi động** (thay vì danh sách số thử nghiệm) | Đã áp dụng (Phase 19), xem lại khi chọn nhà cung cấp |
| BD-27 | `openapi.yaml` viết tay + kiểm thử hợp đồng (request body đồng bộ từ zod, mọi trao đổi integration được validate) | Đã áp dụng (Phase 19.1) |
| BD-28 | SMS gửi bất đồng bộ qua hàng đợi `sms-delivery`; mã OTP trong job được niêm phong AES-256-GCM | Đã áp dụng (Phase 19.1) |
| BD-29 | Trạng thái tài khoản + `SessionState` (PostgreSQL là nguồn sự thật, Redis là cache, lỗi → từ chối) + `AccountAccessService` | Đã áp dụng (Phase 19.1) |
| BD-30 | Chống khóa tài khoản: khóa theo cặp (tài khoản, IP) + throttle tăng dần theo tài khoản; đăng nhập OTP không bị throttle mật khẩu chặn | Đã áp dụng (Phase 19.1) |
| BD-31 | Migration chỉ tiến; bất biến sau commit; kiểm chứng bằng test DB trống, nâng cấp, backup/restore | Đã áp dụng (Phase 19.1) |
| BD-32 | Image đa target (`runtime`, `migrate`); `QUEUE_PREFIX` cho hàng đợi | Đã áp dụng (Phase 19.1) |
| BD-37 | Email chưa xác minh không phải định danh: không duy nhất, không dùng để đăng nhập/khôi phục; `Me.emailVerified` luôn `false` | Đã áp dụng (Phase 21) |
| BD-38 | Lời mời gia đình không có token/SMS: người được mời phải là chủ số điện thoại **đã xác thực** trùng số được mời; luôn 202; không lộ tài khoản có tồn tại | Đã áp dụng (Phase 21) |
| BD-39 | Grant một dòng/scope, `grant_set_id` là `Grant.id`; preset bung thành scope tường minh (snapshot); chỉ chủ dữ liệu tạo; quan hệ và đồng thuận không phải quyền | Đã áp dụng (Phase 21) |
| BD-40 | Rút đồng thuận thu hồi grant liên quan trong cùng giao dịch (hook); cấp lại đồng thuận không làm sống lại grant | Đã áp dụng (Phase 21) |
| BD-41 | `AccessPolicy` đọc PostgreSQL mỗi lần, không cache, không quyền trong JWT; từ chối có quan hệ → 403 + audit giới hạn tần suất; người lạ → 404 không audit | Đã áp dụng (Phase 21) |
| BD-42 | Gỡ quan hệ: một giao dịch hủy yêu cầu, thu hồi grant, đánh dấu `removed` (trạng thái cuối) | Đã áp dụng (Phase 21) |
| BD-43 | Yêu cầu dữ liệu từ cơ sở y tế: chỉ ghi nhận/trả lời/cấp grant `provider`; không có API tạo, không có người đọc, không có trạng thái "đã giao" | Đã áp dụng (Phase 21) |
| BD-44 | Bảng `health_measurements` partition theo tháng trên `measured_at` (có partition DEFAULT); tính duy nhất idempotency nằm ở bảng đăng ký toàn cục `measurement_keys` (PK của bảng partition buộc chứa khóa partition) | Đã áp dụng (Phase 22) |
| BD-45 | Ingest lô là **giao diện nhập**, không phải kết nối thiết bị: không có `devices` (Phase 23) nên chỉ chạy khi `HEALTH_INGEST_FIXTURE_MODE=true` (bị từ chối ở staging/production); mặc định 403 `DEVICE_NOT_ASSIGNED`; chủ thể luôn là người gọi | Đã áp dụng (Phase 22) |
| BD-46 | Không tài nguyên nào cho phép người được cấp quyền **ghi** (`granteeWrite=false` cho mọi tài nguyên); grant `read_write` chỉ ghi nhận mức, chưa mở thao tác ghi nào (BD-11 vẫn mở) | Đã áp dụng (Phase 22) |
| BD-47 | Rollup là dữ liệu dẫn xuất, **tính lại từ số đo thô** (xóa + chèn) trong cùng giao dịch ghi, khóa tư vấn theo (subject, metric); chất lượng `poor` được đếm nhưng không vào thống kê | Đã áp dụng (Phase 22) |
| BD-48 | Baseline tính **lúc đọc** (trung vị 28 ngày, chỉ `good`/`fair`), không lưu bảng; số ngày tối thiểu là tham số lâm sàng chưa được duyệt → mặc định `not_available` | Đã áp dụng (Phase 22) |
| BD-49 | Biến thể (phương pháp HRV, bối cảnh đường huyết), đơn vị cố định, thời gian UTC + ngày địa phương, ngưỡng "cũ" (`stale_after_hours`) là tham số sản phẩm tạm thời, không lâm sàng | Đã áp dụng (Phase 22) |
| BD-50 | **Hoãn toàn bộ Phase 23** (devices, pairing, assignment, status, firmware, ingest thật): chưa có phần cứng, tài liệu hay SDK; giữ khóa ingest; BD-14 vẫn mở; không mô phỏng thiết bị | Đã quyết (chủ dự án) |

---

### BD-01 Modular monolith
- **Bối cảnh:** một nhóm nhỏ, 75 màn hình, miền dữ liệu liên kết chặt (quyền ↔ dữ liệu sức khỏe ↔ thông báo). Yêu cầu không dùng microservices/Kubernetes/Kafka.
- **Quyết định:** một codebase NestJS, mỗi module sở hữu bảng riêng và chỉ lộ public service; tiến trình `api` và `worker` tách để công việc nền không ảnh hưởng độ trễ API.
- **Phương án khác:** microservices (chi phí vận hành, giao dịch phân tán); serverless functions (cold start, khó outbox).
- **Hệ quả:** ranh giới module phải được cưỡng chế bằng lint; tách service sau này (risk engine FastAPI) qua HTTP nội bộ.

### BD-02 NestJS + zod
- Có DI, module, guard/interceptor phù hợp phân quyền tập trung; TypeScript chung với frontend; zod đã dùng ở frontend (có thể chia sẻ schema `validateManual`). `class-validator` không dùng để tránh hai hệ validate.

### BD-03 PostgreSQL 16 duy nhất
- Ràng buộc toàn vẹn (partial unique cho slot lịch hẹn, assignment thiết bị, sự kiện SOS mở), transaction cùng outbox, partition. Không dùng NoSQL riêng cho số đo ở MVP.

### BD-04 TimescaleDB: chưa dùng
- **Bối cảnh:** ước lượng ~17 triệu dòng/tháng cho 10 000 người dùng (DEPLOYMENT §11).
- **Quyết định:** PostgreSQL thường + partition theo tháng + rollup hourly/daily do worker tính.
- **Tiêu chí xem xét lại (bất kỳ):** > 50 triệu dòng/tháng **và** > 100 GB/tháng; độ trễ rollup > 5 phút kéo dài; p95 truy vấn series > 300 ms sau tối ưu index. Chi tiết: HEALTH_DATA_ARCHITECTURE §8.
- **Hệ quả:** thiết kế bảng giữ tương thích hypertable (khóa thời gian `measured_at`, không FK vào bảng partition).

### BD-05 Prisma + SQL thô
- Prisma cho model/CRUD/type-safety; migration SQL thô cho partition, CHECK, partial unique index, trigger append-only, `tstzrange`. Truy vấn series/rollup dùng `$queryRaw` có tham số (không nối chuỗi). Spike ở Phase 18 để xác nhận; nếu Prisma cản trở partition quá nhiều → cân nhắc Kysely/Drizzle cho module `health-data` (ghi lại decision mới).

- **Kết quả spike Phase 18:** migration SQL thô + `schema.prisma` hoạt động cùng nhau; `prisma migrate diff` bỏ qua CHECK, partial index, hàm SQL nên kiểm tra drift (`npm run db:drift`) chỉ báo lệch thật. Bảng partition theo tháng được tạo/định tuyến/prune đúng (test tích hợp `database.spec.ts`). Lưu ý: điều kiện thời gian phải là tham số/literal — biểu thức `timestamptz + interval` chỉ STABLE nên pruning dời sang lúc thực thi.

### BD-06 Redis + BullMQ + outbox
- Sự kiện quan trọng (ingested → rollup, alert → notification, SOS) ghi `outbox_events` cùng transaction với thay đổi dữ liệu; relay đẩy sang BullMQ; consumer idempotent. Sự kiện nhẹ dùng event emitter trong tiến trình.

### BD-07 Không dùng RLS ở MVP
- Quyết định truy cập gồm quan hệ + grant + hết hạn + consent + loại tài nguyên — đặt ở `access` module, test bằng ma trận. RLS lặp lại logic, khó test với Prisma và pool kết nối. Phòng thủ chiều sâu: repository luôn lọc theo `subject_user_id`, role DB `puso_app` không có DDL. **Xem lại** khi có client truy cập DB trực tiếp (BI, admin) hoặc sau pentest.

### BD-08 `care_relationships` có hướng
- Nhãn quan hệ ("Bố"), quyền và tầm nhìn phụ thuộc người xem; nhóm gia đình đối xứng không biểu diễn được "con xem bố nhưng bố không xem con". Nhóm gia đình (`family_groups`) chỉ cần cho gói thanh toán (màn 24) → hoãn tới khi làm Subscription.

### BD-09 Token
- Access JWT EdDSA 10 phút (xác minh không cần DB, xoay khóa bằng `kid`) + kiểm tra `sid` bị thu hồi trong Redis để logout có hiệu lực ngay. Refresh opaque lưu hash, rotation, reuse detection, cookie `__Host-` HttpOnly SameSite=Strict. Access token không lưu localStorage. Chi tiết: SECURITY_ARCHITECTURE §1.

### BD-10 403 vs 404
- Giữ hợp đồng frontend hiện có (`AccessDeniedError` → màn `PermissionDenied` với nút xin quyền) khi có quan hệ; với người không liên quan trả 404 để không lộ sự tồn tại tài nguyên.

### BD-11 Ghi thay người thân — **MỞ**
- **Hiện trạng demo:** có scope đọc là ghi được (nhập số đo, thêm thuốc, đặt lịch, tải tài liệu, đổi trạng thái cảnh báo).
- **Đề xuất mặc định an toàn:** grant có `level ∈ {read, read_write}`; ghi cần `read_write`; preset `full` cấp `read_write` cho `meds`, `appointments` **[cần xác nhận]**.
- **Cần quyết định:** những scope nào cho phép ghi thay; có cần chủ dữ liệu xác nhận từng thao tác ghi không; số đo nhập thay có gắn nhãn "do người thân nhập" (đề xuất: có, qua `created_by`).

### BD-12 Risk `not_available`
- Không chuyển điểm nguy cơ seed vào DB. Chỉ ghi `risk_assessments` từ model `approved` (ứng dụng + trigger). Xem AI_INTEGRATION_ARCHITECTURE.

### BD-13 Trạng thái trung thực cho phụ thuộc ngoài
- SOS: `dispatchStatus: not_supported`, timeline chỉ ghi điều đã xảy ra. Lịch hẹn: `pending` cho tới khi cơ sở xác nhận. Availability: `source: none` thay vì bịa giờ. Rating: `null`.

### BD-14 Web Bluetooth hay native — **MỞ**
- iOS Safari không hỗ trợ Web Bluetooth; đồng bộ nền và push cần native. Khuyến nghị vỏ native (Capacitor) quanh frontend hiện tại. Quyết định trước Phase 23. Backend không đổi theo lựa chọn.

### BD-15 Hosting — **MỞ**
- Phụ thuộc đánh giá yêu cầu lưu trữ dữ liệu tại Việt Nam (SECURITY §10 L2) và chuyển dữ liệu ra nước ngoài (L3). Thiết kế container-first để không khóa nhà cung cấp.

### BD-16 Nguồn sự thật OpenAPI
- Phase 16–17: `openapi.yaml` và API_DESIGN §5–6 sinh từ một bảng endpoint (đã validate OpenAPI 3.1). Kế hoạch ban đầu "từ Phase 18 sinh từ code" **không được thực hiện** ở Phase 18–19 (audit H-2) và được **thay thế bằng BD-27** ở Phase 19.1: sinh toàn bộ spec từ mã cần thêm decorator/DTO trùng lặp cho response và lỗi, trái yêu cầu "không tạo DTO trùng lặp chỉ để sinh Swagger".

### BD-17 Không cache phân quyền
- Thu hồi quyền phải có hiệu lực ở request kế tiếp. Truy vấn grant có index `(subject, grantee) WHERE revoked_at IS NULL`; đo ở Phase 22/30 trước khi tính cache (nếu cache: TTL ≤ 30 s + xóa theo sự kiện).

### BD-18 Định dạng dữ liệu API
- ISO 8601, mã enum `snake_case` khớp CHECK của DB; nhãn hiển thị tiếng Việt và định dạng thời gian do adapter frontend tạo (FRONTEND_API_MAPPING §1). Server không trả chuỗi UI.

### BD-19 Chỉ chủ dữ liệu quản lý quyền
- Người xem chỉ được *xin* quyền. Đổi hành vi demo ở 12c, 21a, 70 (FRONTEND_API_MAPPING §3 C1–C2). Cần UX duyệt cách hiển thị (giữ bố cục đã duyệt, đổi trạng thái điều khiển).

### BD-20 Vị trí mã backend
- Thư mục `backend/` trong repo hiện tại (cùng CI, cùng tài liệu, chia sẻ schema zod sau này qua `packages/shared` nếu cần). Không di chuyển mã frontend.

### BD-21 Prisma 6, cảnh báo `npm audit` và spike Prisma 7 (Phase 19.1, audit M-8)
- Phase 18–19: `npm audit --omit=dev` báo lỗ hổng trong phụ thuộc cấu hình của Prisma 6 CLI (`effect`, `deepmerge-ts`).
- **Spike Prisma 7 (19.1):** bản 7.x mới nhất lúc kiểm tra (7.10.1) *vẫn* phụ thuộc `effect` bản có lỗ hổng, và đòi `prisma.config.ts` + driver adapter (`@prisma/adapter-pg`) thay cho URL trong schema — tức là nâng major không đóng được cảnh báo mà lại phải viết lại phần kết nối và script migrator. Kết luận: **chưa nâng**.
- **Đã áp dụng:** `overrides` trong `package.json` ép `effect@3.22.6` và `deepmerge-ts@8.0.2` (bản vá, cùng major mà Prisma 6.19 khai báo); `prisma validate/generate/migrate` và toàn bộ test chạy bình thường với bản ép. Image `runtime` gỡ Prisma CLI và các gói `devOptional` (script `prune-dev-optional.js`), CI kiểm tra image không còn chúng. Migration chạy từ image `migrate` riêng.
- Kết quả: `npm audit --omit=dev` = 0 lỗ hổng; CI chặn ở mức moderate trở lên cho phụ thuộc production. Cảnh báo moderate trong devDependencies (jest → glob/minimatch) được **báo cáo, không chặn và không tắt**; theo dõi bản vá của Jest.
- Không dùng `npm audit fix --force`. Xem lại trước Phase 22 (health-data dùng raw SQL nhiều nhất) hoặc khi Prisma 7 hết phụ thuộc `effect` có lỗ hổng.

### BD-22 Tạo partition bằng SECURITY DEFINER
- Role ứng dụng `puso_app` không có DDL. Hàm `ensure_monthly_partitions(parent, months_ahead)` thuộc `puso_migrator`, `SECURITY DEFINER`, `search_path` cố định, chỉ nhận bảng partitioned, giới hạn 0–24 tháng; `puso_app` chỉ có EXECUTE. Thay thế: chạy job tạo partition bằng role migrator (cần thêm bí mật trong worker) — bị loại.

### BD-23 JWT EdDSA qua thư viện `jose` (đổi ở Phase 19.1, audit M-9)
- Phase 19 tự cài JWS compact trên `node:crypto` vì `jose` v6 chỉ là ESM. Phase 19.1 chuyển sang `jose` 6.2 (Node ≥ 22 hỗ trợ `require()` module ESM; Jest dùng transformer `test/support/esm-to-cjs.js`) để giảm mã mật mã tự viết. Giao diện `AccessTokenService` không đổi; mọi test cũ vẫn chạy. Bộ xác minh chỉ nhận `alg=EdDSA`, `typ=JWT` và một `kid` đã cấu hình. Header có thêm trường nào (`jku`, `jwk`, `x5u`, `crit`…) thì bị từ chối. Token phải có đủ `iss`/`aud`/`sub`/`sid`/`role`/`iat`/`exp`/`jti` và sống tối đa 1 giờ.
- Khóa nằm trong `JWT_SIGNING_KEYS`, dạng `{"keys":[JWK Ed25519…]}`. Khóa đầu tiên dùng để ký, mọi khóa đều dùng để xác minh. Xoay khóa: tạo bằng `scripts/generate-jwt-key.js '<json cũ>'`, rồi gỡ khóa cũ sau khi đã qua `ACCESS_TOKEN_TTL_SECONDS`.
- Chưa có endpoint JWKS công khai vì hiện chỉ API tự xác minh token của mình. Sẽ thêm khi có bên ngoài cần xác minh.
- Có unit test cho các trường hợp: giả mạo payload, `alg=none`, HS256, khóa lạ, `typ` sai, `iat` ở tương lai, header thừa, hết hạn, xoay khóa. Quy trình xoay: `runbooks/jwt-key-rotation.md`.

### BD-24 Đăng ký/khôi phục không tiết lộ tài khoản
- `register` và `recovery/start` luôn trả `202 {challengeId, expiresAt, resendAfter}`. Số đã có tài khoản nhận SMS "số đã có tài khoản", không nhận mã. Số chưa có tài khoản khi khôi phục thì không nhận gì (`delivery_status = suppressed`). Cả hai trường hợp đều tạo một challenge mồi, lưu HMAC của một bí mật ngẫu nhiên nên không bao giờ xác minh được.
- Mọi nhánh đều băm argon2 và chịu cùng giới hạn tần suất. Test tự động so sánh trung vị thời gian phản hồi của hai nhánh (tỉ lệ phải nằm trong 0,5–2).
- Kết quả gửi SMS (`sent`/`delivery_failed`/`dev_logged`/`suppressed`) được ghi **trung thực** trong `otp_challenges.delivery_status`, nhưng **không** trả về client, vì trả về sẽ làm lộ số nào có tài khoản. Khi SMS lỗi, người dùng gửi lại sau `resendAfter`. Không nơi nào ghi "đã gửi" khi chưa gửi.
- Đăng ký lại một số chưa xác minh: lần đăng ký sau cùng thắng, mọi challenge trước đó bị hủy. Nhờ vậy mã cũ không thể kích hoạt tài khoản mang mật khẩu do người khác đặt.
- Email trùng với tài khoản khác thì bị bỏ qua, không gắn vào tài khoản và không báo lỗi. Báo lỗi sẽ làm lộ email đó đã có tài khoản. Người dùng thêm email ở Phase 20.

### BD-25 Audit log đưa lên Phase 19
- Sự kiện auth phải được ghi audit (đăng nhập, khóa, reuse, đổi mật khẩu, thu hồi phiên), nên bảng `audit_logs` (partition theo tháng, trigger chặn UPDATE/DELETE, `puso_app` chỉ có SELECT/INSERT) và `AuditService.record()` (ghi đồng bộ, có thể chạy trong cùng transaction) được làm ngay ở Phase 19. Phần đọc (`/me/access-log`) vẫn để Phase 20.
- `details` chỉ chứa id, mã và lý do. Nếu tên khóa có dạng `pass|otp|code|token|secret|phone|value|cookie` thì service ném lỗi. IP chỉ lưu dưới dạng HMAC (`LOG_HASH_PEPPER`).

### BD-26 Chưa có nhà cung cấp SMS
- Hiện chỉ có `SmsSender` dạng adapter `log`. Adapter này trả `dev_logged`, không bao giờ trả `sent`, và chỉ in mã OTP khi `NODE_ENV=development` (số điện thoại được che). Env validation từ chối `SMS_PROVIDER=log` ở staging/production, nên các môi trường đó không khởi động được cho tới khi tích hợp nhà cung cấp thật. Plan dự kiến dùng "danh sách số thử nghiệm" cho staging; phương án này chưa làm vì cũng cần một nhà cung cấp gửi thật.

- **Phase 19.1:** việc gửi chuyển sang hàng đợi (BD-28); adapter `log` giữ nguyên. Không tích hợp nhà cung cấp trả phí.

### BD-27 Kiểm thử hợp đồng OpenAPI (Phase 19.1, audit H-2)
- `openapi.yaml` là tài liệu viết tay; ba lớp kiểm chứng giữ nó đúng với mã:
  1. **Request body**: schema zod là nguồn duy nhất (`AUTH_REQUEST_BODIES`); `npm run openapi:sync` ghi `z.toJSONSchema(..., io:'input')` vào `components.schemas`; unit test so sánh từng component với zod (lệch → fail).
  2. **Mọi trao đổi HTTP trong test integration** được validate (Ajv, JSON Schema 2020-12): status có được khai báo, content-type, schema thân response, header bắt buộc (`Retry-After`, `Set-Cookie`), và thân request của lời gọi thành công. Vi phạm làm fail test đó. Teardown toàn cục yêu cầu mỗi operation `x-implemented: true` có ít nhất một trao đổi 2xx được validate.
  3. **Route**: test liệt kê route Nest đang phục vụ ↔ spec theo hai chiều; `@Public` ↔ `security: []`; mỗi route có body dùng `ZodValidationPipe` với *chính đối tượng* schema của component.
- Không sinh spec từ decorator, không tạo DTO class trùng lặp. Spec hợp lệ cú pháp chưa đủ để coi là đúng — chỉ ba lớp trên mới chứng minh.
- Giới hạn: chỉ kiểm chứng các trường hợp mà test integration thực sự gọi; trạng thái lỗi hiếm (500) được khai báo nhưng không phải lúc nào cũng được kích hoạt.

### BD-28 SMS bất đồng bộ, mã niêm phong (Phase 19.1, audit M-1)
- API tạo challenge trong DB (`delivery_status='queued'`) rồi đẩy job vào hàng đợi `sms-delivery` (jobId `otp-<challengeId>`), trả 202 ngay; thời gian phản hồi không còn phụ thuộc nhà cung cấp SMS.
- Job không chứa số điện thoại (worker đọc từ DB) và không chứa mã rõ: mã được niêm phong AES-256-GCM, khóa dẫn xuất HKDF từ `OTP_PEPPER` (`info=puso/otp-delivery/v1`), AAD = `challengeId`. Job bị xóa khi xong hoặc thất bại hẳn (`removeOnComplete/removeOnFail`). Mã rõ không có trong outbox, audit hay log (trừ adapter `log` ở `development`).
- Worker: chỉ gửi khi challenge còn `queued`; đã dùng/hết hạn/bị thay thế → `cancelled`, không gửi; HMAC của mã giải niêm phong không khớp → `delivery_failed`, không thử lại; timeout gửi 10 s; thử lại `SMS_MAX_ATTEMPTS` lần với backoff mũ; lần cuối lỗi → `delivery_failed`. Không bao giờ ghi `sent` khi nhà cung cấp chưa xác nhận.
- Giao hàng *ít nhất một lần*: worker chết sau khi nhà cung cấp nhận nhưng trước khi ghi DB → có thể gửi trùng cùng mã (không phải mã khác). Chấp nhận.
- Challenge mồi (BD-24) cũng đẩy job để khối lượng công việc trên đường API đồng nhất.

### BD-29 Trạng thái tài khoản và hiệu lực tức thời (Phase 19.1, audit M-7)
- Trạng thái: `pending_verification`, `active`, `suspended`, `deletion_pending`, `deleted` (`locked` bị bỏ — khóa tạm vì đăng nhập sai nay là throttle trong Redis, không phải trạng thái tài khoản; dữ liệu cũ `locked` → `suspended` trong migration).
- `AccountAccessService` (giao diện công khai của module auth): `revokeAllSessions(userId, reason)` và `setAccountStatus(userId, status, actor)` — khóa hàng `FOR UPDATE`, thu hồi mọi phiên trong cùng transaction, ghi audit `auth.account.status_changed`. Phase 20 dùng nó cho quy trình xóa tài khoản.
- `SessionState` trong guard: Redis giữ `sess_revoked:<sid>` (TTL = TTL access + 60 s) và cache `sess_ok:<sid>` 30 s. Cache trống → hỏi PostgreSQL (phiên chưa thu hồi, chưa hết hạn **và** `users.status='active'`). **PostgreSQL là nguồn sự thật**; mất Redis chỉ làm tăng truy vấn DB; Redis lỗi → hỏi DB; DB lỗi → từ chối (fail closed). Thu hồi đánh dấu Redis trước và sau transaction, gỡ đánh dấu nếu transaction lỗi.
- Đo (máy dev, PostgreSQL local): `GET /me` trung vị ≈10,2 ms khi cache ấm, ≈10,7 ms khi buộc hỏi DB mỗi request — chi phí truy vấn kiểm tra phiên < 1 ms. Số đo chỉ mang tính tương đối; đo lại ở Phase 30.
- Tạm ngưng: đăng nhập đúng mật khẩu/OTP → 403 `FORBIDDEN` (thông báo liên hệ hỗ trợ); sai → 401 như thường (không lộ trạng thái cho người không biết mật khẩu). `deletion_pending`/`deleted` → `INVALID_CREDENTIALS`.

### BD-30 Chống khóa tài khoản do kẻ tấn công (Phase 19.1, audit M-10)
- Phase 19 khóa *tài khoản* sau 5 lần sai từ bất kỳ đâu → ai biết số điện thoại cũng khóa được nạn nhân. Chính sách mới:
  - (tài khoản, IP): 5 lần sai / 15 phút → khóa cặp đó 15 phút.
  - Tài khoản (mọi IP): 20 lần sai / 60 phút → throttle tăng dần 5/15/30/60 phút (mức giữ 24 h), audit `auth.login.throttled`.
  - IP: 30 lần sai / 15 phút.
  - SMS báo khóa tối đa 1 lần/giờ/người dùng.
  - Đăng nhập bằng OTP (audit M-6) **không** bị throttle mật khẩu chặn; khôi phục mật khẩu xóa throttle.
- Đổi mật khẩu sai: 5 lần / 15 phút / người dùng → 429, audit `auth.password.change_failed` (actor là người dùng), **không** khóa đăng nhập.
- Không dùng CAPTCHA trả phí. Bảo vệ brute-force vẫn còn: kẻ tấn công phân tán thử được tối đa ~20 mật khẩu/giờ/tài khoản trước khi throttle tăng dần.

### BD-31 Migration chỉ tiến (Phase 19.1, audit M-3)
- Xem `MIGRATION_POLICY.md`. Thay yêu cầu "migration tiến/lùi được test" của DoD bằng: bất biến sau commit (`npm run db:immutable`), test DB trống, test nâng cấp có dữ liệu, test backup/restore vào DB cô lập.

### BD-32 Image và hàng đợi (Phase 19.1)
- `Dockerfile` có target `runtime` (mặc định, chỉ phụ thuộc production, không Prisma CLI/TypeScript) và `migrate` (Prisma CLI, chạy `migrate deploy` bằng role migrator).
- `QUEUE_PREFIX` (mặc định `bull`) tách không gian khóa BullMQ: test dùng prefix riêng mỗi worker Jest và mỗi app; môi trường dùng chung Redis có thể tách nhau.

## BD-33 — Vòng đời yêu cầu xóa tài khoản (Phase 20)
- **Bốn trạng thái phải phân biệt:** (1) *đã yêu cầu xóa* — hàng `deletion_requests.status='pending'`; (2) *đã ngắt truy cập* — `users.status='deletion_pending'` và mọi phiên bị thu hồi; (3) *đang xử lý xóa dữ liệu*; (4) *đã xóa vĩnh viễn* (`users.deleted_at`, `status='deleted'`). **Phase 20 chỉ làm (1) và (2)**, trong **một** giao dịch (`AccountAccessService.setAccountStatus(..., inTransaction)`): hàng yêu cầu + đổi trạng thái + thu hồi phiên + audit + outbox cùng commit hoặc cùng hủy. (3) và (4) **chưa được triển khai**; API trả `status: "pending"` và `scheduledFor`, không bao giờ nói "đã xóa".
- **Xác nhận gần đây:** phải gửi mật khẩu hiện tại (`currentPassword`); sai tối đa 5 lần/15 phút (`reauth_fail`, 429), có audit `auth.reauth.failed`; không khóa đăng nhập. Token bị đánh cắp một mình không đủ để yêu cầu xóa.
- **Không dùng `Idempotency-Key`** cho endpoint này (khác thiết kế gốc, cờ `I`): kho idempotency lưu băm của body, mà body chứa mật khẩu — băm không có muối đó có thể bị dò ngoại tuyến. Trùng lặp được chặn bằng chỉ mục duy nhất một yêu cầu `pending` mỗi người (409) và bằng việc thu hồi phiên (401).
- **Trì hoãn 30 ngày** lấy từ API_DESIGN §6.2 (đã duyệt), ghi ở `scheduled_for`. **Chưa có** worker xóa sau hạn, **chưa có** hủy yêu cầu (đăng nhập bị từ chối ở `deletion_pending`, BD-29; cần quy trình phục hồi riêng), **chưa** xử lý bản sao lưu và thời hạn lưu giữ pháp lý — xem câu hỏi mở 10. Không tuyên bố bản sao lưu đã bị xóa.

## BD-34 — Sổ đồng thuận (Phase 20)
- `consent_records` chỉ thêm (trigger chặn UPDATE/DELETE với **mọi** role, kể cả migrator; `puso_app` chỉ INSERT/SELECT). Trạng thái hiện tại = bản ghi mới nhất theo (người dùng, mục đích); hết hạn (`expires_at`) thì không còn tính là đã đồng ý.
- Đồng thuận theo **mục đích** (6 mục đích của `consent_purposes`); không có "đồng ý chung". Mỗi quyết định ghi `purpose_version`; client phải gửi `textVersion` đúng phiên bản hiện hành, sai → 409 (người dùng không thể đồng ý với văn bản họ chưa thấy). Gửi lại cùng quyết định → không ghi thêm bản ghi (khóa tư vấn theo (user, purpose)); bản ghi dùng `clock_timestamp()` để thứ tự chặt chẽ.
- **Rút đồng thuận** = ghi một quyết định `granted=false`; nó có nghĩa là *dừng xử lý theo mục đích đó từ thời điểm này*, **không** xóa dữ liệu đã có và không xóa bằng chứng đồng thuận cũ. Các module sau (Phase 21+) phải kiểm tra đồng thuận trước khi xử lý.
- **Đồng thuận không thay thế phân quyền:** nó chỉ là một điều kiện đầu vào cho `AccessPolicy` của Phase 21 (consent + grant + quan hệ). Phase 20 không triển khai chia sẻ.
- **Văn bản đồng thuận:** hiện là bản nháp **version 0** (`DRAFT — chờ văn bản đã được duyệt pháp lý`). Ở `staging`/`production`, **cấp** đồng thuận trên văn bản version 0 bị từ chối (409); rút luôn được phép. Văn bản thật là phụ thuộc bên ngoài (L1), chưa có.
- `CONSENT_LOCKED` (rút đồng thuận bắt buộc cho thiết bị đang dùng) cần module `devices` (Phase 23): **chưa được kích hoạt**, không giả lập.
- Các khung `source` phía máy chủ (`device_pairing`, `provider_request`) không nhận từ client.

## BD-35 — Hồ sơ sức khỏe và tiền sử bệnh (Phase 20)
- `health_profiles` chỉ chứa thuộc tính, không chứa số đo (cân nặng là số đo — Phase 22). Giá trị thiếu là `NULL`/`[]`, không bao giờ là giá trị mặc định "bình thường". `PUT` thay thế toàn bộ tập trường ghi được. Giới hạn chỉ là giới hạn kỹ thuật (chiều cao 50–250 cm, 1 chữ số thập phân).
- `preferredProviderId` chỉ nhận `null` cho tới Phase 26 (chưa có danh bạ để kiểm chứng; không FK).
- Tiền sử: client chỉ tạo được mục `self_reported`; `provider_verified` không do client đặt và không bị `PUT` chạm tới. `medical_history_status` phân biệt *chưa trả lời* (`not_provided`) với *khai rõ không có* (`none_known`) với *có mục* (`provided`) — màn 02e có lựa chọn "Không có bệnh lý nền", một danh sách rỗng không biểu diễn được điều đó. Mục khớp (nhóm + nhãn, không phân biệt hoa thường) được cập nhật tại chỗ để giữ `id` và `recorded_at`; mục bị bỏ là xóa mềm.
- Bổ sung so với thiết kế: `GET /me/health-profile` và `GET /me/medical-history` (đọc lại của chính chủ). Thiết kế chỉ có `GET /members/{memberId}/...` thuộc Phase 21 và bị cấm mở sớm.

## BD-36 — Nhật ký truy cập dữ liệu của tôi (Phase 20)
- `GET /me/access-log` là một **phép chiếu hẹp** của `audit_logs`: chỉ bản ghi có `subject_user_id` = người gọi, do **người khác** thực hiện, có `action` thuộc không gian `data.*`, `outcome ∈ {allowed, denied}`. Sự kiện bảo mật (đăng nhập, đổi mật khẩu…), hành động của chính mình và sự kiện ẩn danh không hiện. Trường trả về cố định: `at, actorName, actorType, action, scope, outcome` — không có `ip_hash`, `request_id`, `client_label`, `resource_id`, `details`.
- Quy ước cho các phase sau: mọi lần đọc dữ liệu của người khác phải ghi audit `data.<tài nguyên>.<hành động>` với `subject_user_id`. Hiện chưa có endpoint đọc chéo người dùng nào, nên danh sách thường rỗng — đó là trạng thái đúng, không phải lỗi.

## BD-37 — Email không phải định danh (Phase 21)
- Email người dùng nhập là dữ liệu **chưa xác minh** (không có nhà cung cấp email, không có luồng xác minh). Migration `20261206000000_email_not_identifier` bỏ ràng buộc duy nhất `users_email_key`; đăng nhập, đăng ký, OTP và khôi phục chỉ nhận số điện thoại (`parseLogin` trả `null` với email). `Me.emailVerified` luôn `false`; `PATCH /me` không còn 409 vì trùng email.
- **Lý do:** email duy nhất mà chưa xác minh cho phép chiếm trước email của người khác và dò xem email đã đăng ký. Sửa tối thiểu, không giả lập xác minh. Khi có nhà cung cấp email (ngoài phạm vi), thêm cột/luồng xác minh bằng migration mới.

## BD-38 — Lời mời gia đình (Phase 21)
- Thiết kế gốc có token qua SMS; hiện **không có kênh SMS** ngoài OTP (đường niêm phong). Vì vậy lời mời gắn với **số điện thoại E.164**: chỉ người đăng nhập có số **đã xác thực** đúng bằng số được mời mới chấp nhận/từ chối được; người khác nhận 404. `POST /family/invitations` luôn 202 và `counterpartName: null` (không dò tài khoản). Gửi lại cho cùng số trả lời mời đang chờ; đã có quan hệ cùng chiều → 409; tối đa 20 lời mời đang chờ, 10 lời mời/ngày; hạn 7 ngày (đánh giá lười, hiển thị `expired`).
- `direction`: `i_care_for_them` ⇒ người mời là viewer; `they_care_for_me` ⇒ người mời là subject. **Chấp nhận không cấp scope nào** (trả lời câu hỏi mở 2: không cấp gì cho tới khi chủ dữ liệu chọn).
- Rủi ro còn lại: số điện thoại bị tái cấp cho người khác trong 7 ngày hiệu lực. Giới hạn bởi TTL; không có giám hộ (vai trò `guardian` bị CHECK chặn).
- Bỏ `InvitationAccept {token}` khỏi OpenAPI; thêm `DELETE /family/invitations/{id}` (người mời hủy).

## BD-39 — Grant và preset (Phase 21)
- Một dòng `access_grants` cho mỗi (subject, grantee, scope); `grant_set_id` nhóm các dòng của một thao tác và là `Grant.id` của API. `PUT` thay thế (dòng cũ `revoke_reason='replaced'`). Preset **bung thành scope tường minh khi áp dụng**; đổi bảng preset sau này **không** nới quyền của grant đã có (policy không import `PRESETS` — có test).
- CHECK `granted_by = subject_user_id`: chỉ chủ dữ liệu cấp quyền; không ủy quyền tiếp. Mức `read_write` được lưu và đánh giá đúng nhưng **chưa có thao tác ghi** dùng nó (BD-11 còn mở). Duyệt yêu cầu quyền luôn ở mức `read`. Hạn dùng tương lai và ≤ 10 năm. Không wildcard, scope lạ → 422.
- Cấp grant cần đồng thuận `family_sharing` hiện hành của chủ dữ liệu (403 `CONSENT_REQUIRED` + `purpose`). Đồng thuận **không phải** quyền: thiếu grant vẫn 403.

## BD-40 — Đồng thuận và grant (Phase 21)
- `ConsentWithdrawalHooks` (đặt ở `common/consent`, tránh import vòng) cho `AccessModule` đăng ký: rút `family_sharing` thu hồi mọi grant `user` của người rút; rút `provider_sharing` thu hồi grant `provider`; cùng giao dịch với bản ghi rút, `revoke_reason='consent_withdrawn'`. Quyết định còn kiểm đồng thuận hiện hành mỗi lần (phòng thủ chiều sâu), nên hiệu lực là tức thì kể cả trước khi hook chạy xong.
- Cấp lại đồng thuận **không** khôi phục grant (chủ dữ liệu phải chia sẻ lại — bằng chứng đồng thuận cũ vẫn nguyên, sổ chỉ-thêm).
- Văn bản đồng thuận vẫn là bản nháp version 0 (BD-34); không phải văn bản pháp lý.

## BD-41 — Quyết định truy cập và audit từ chối (Phase 21)
- Không cache quyết định; một truy vấn tập hợp (`effectiveAccess`) cho cả danh sách; không có quyền trong JWT; Redis mất không đổi kết quả; nhiều instance cùng đọc PostgreSQL. Quyết định, đọc dữ liệu và audit chung một giao dịch READ COMMITTED: thu hồi commit sau quyết định không ảnh hưởng request đang chạy (cửa sổ mili-giây); mọi request bắt đầu sau commit bị từ chối.
- Tài khoản người đọc không `active` → 401 dù token còn hạn. Chủ thể `suspended`/`deletion_pending` hoặc không tồn tại hoặc không quan hệ → **cùng 404**. Có quan hệ nhưng thiếu quyền → 403 `PERMISSION_DENIED{memberId, scope}`; **không** nêu lý do trong body (khác ghi chú `reason` ở AUTHORIZATION_MATRIX — lý do nằm trong audit) để không lộ trạng thái đồng thuận.
- Audit từ chối chỉ ghi khi người đọc **có quan hệ**, tối đa 1 bản ghi/5 phút/(actor, subject, scope) (Redis; Redis lỗi → vẫn ghi). Người lạ dò → 404, không ghi (tránh khuếch đại và ghi vào nhật ký người khác).

## BD-42 — Gỡ quan hệ (Phase 21)
- Một trong hai bên gỡ: trong một giao dịch — hủy yêu cầu quyền đang chờ, khóa grant của subject, đánh dấu `removed` (trạng thái cuối, trigger), thu hồi grant `relationship_removed`, audit. Mời lại tạo quan hệ **mới**, không hồi sinh grant cũ.

## BD-43 — Yêu cầu dữ liệu từ cơ sở y tế (Phase 21)
- `provider_data_requests` là yêu cầu *được xem* hạng mục dữ liệu trong `window_days`, **không** phải xuất, sửa hay xóa dữ liệu (đó là việc khác). Không bịa hạn pháp lý. Chỉ có liệt kê và trả lời (`approve|partial|decline`, `@Idempotent`); đồng ý tạo grant `provider` đúng scope/hạn và `metric_filter`, cần `provider_sharing`. **Không có API tạo** (seed/admin) và **không có người dùng/endpoint đọc của cơ sở y tế**, nên không có dữ liệu nào được gửi — trạng thái chỉ `pending|approved|partially_approved|declined|expired`, không có "đã giao". `provider_id` chưa có FK (Phase 26).
- `DELETE` trên `access_grants` bị trigger chặn trực tiếp nhưng cho phép khi là hệ quả xóa người dùng (`pg_trigger_depth() > 1`, migration `20261206000200`). Lưu ý: `consent_records` chặn xóa người dùng đã có đồng thuận (Phase 20) — quy trình xóa thật vẫn là câu hỏi mở 10.

## BD-44 — Partition và idempotency toàn cục (Phase 22)
- `health_measurements` partition `RANGE (measured_at)` theo tháng, PK `(id, measured_at)`, `UNIQUE (public_id, measured_at)`. Migration tạo sẵn tháng −3…+3 và partition `DEFAULT` (không bao giờ mất dòng: dữ liệu ngoài dải rơi vào DEFAULT, worker hằng ngày tạo trước tháng tới và **cảnh báo** nếu DEFAULT có dòng; `ensure_health_partitions` chuyển dòng từ DEFAULT sang partition mới, có chặn biên 2000-01…+24 tháng).
- Ràng buộc duy nhất trên bảng partition phải chứa khóa partition ⇒ không thể có `UNIQUE (subject, source, key)` xuyên partition. Giải pháp: bảng `measurement_keys` PK `(subject_user_id, source, idempotency_key)` (+ băm payload). Ghi khóa trước (`ON CONFLICT DO NOTHING`), dòng đo chỉ chèn khi thắng khóa → cùng khóa + cùng payload = trùng, cùng khóa + payload khác = `IDEMPOTENCY_CONFLICT`. Không trùng chỉ vì **giá trị** bằng nhau.
- `measurement_revisions` không có FK vào bảng partition (tương thích TimescaleDB về sau); `device_id` chưa có FK tới `devices` (Phase 23).
- Sửa `measured_at` sang tháng khác: PostgreSQL chuyển dòng giữa các partition (đã kiểm thử).
- Role ứng dụng: `SELECT/INSERT/UPDATE` trên `health_measurements`, **không** `DELETE`/`TRUNCATE` (xóa là mềm, `deleted_at`).
- Không dùng TimescaleDB (BD-04 giữ nguyên); không đặt thời hạn lưu giữ (chưa có quyết định pháp lý) — không có job xóa/detach partition.

## BD-45 — Ingest lô chỉ ở chế độ fixture (Phase 22)
- Chưa có thiết bị thật, chưa có `devices`/assignment (Phase 23, BD-14), nên **không ai chứng minh được mình sở hữu thiết bị**. Cho người dùng tự khai `deviceId`/`source` ở môi trường thật = giả mạo nguồn thiết bị.
- Do đó `POST /ingest/batches`: mặc định `403 DEVICE_NOT_ASSIGNED`; chỉ khi `HEALTH_INGEST_FIXTURE_MODE=true` (mặc định `false`; `env.ts` **từ chối khởi động** ở staging/production nếu bật) thì nhận lô để kiểm thử hợp đồng/hiệu năng. Vẫn cần JWT + consent `device_data`; không có endpoint không xác thực; không có tham số chủ thể (dữ liệu luôn của người gọi).
- Nguồn (`watch|cuff`) và `verification='device_reported'` do **kênh** quyết định, không do client: client không gửi được `verification`, `manual`, `verified_record` (schema strict, 422).
- Ngữ nghĩa: lô ≤ 500 bản ghi (413 nếu quá), **chấp nhận theo từng bản ghi** (bản ghi sai báo trong `rejected[{clientRecordId, code}]`, không chặn bản ghi khác), toàn bộ phần chấp nhận + khóa + bản ghi lô + rollup + outbox commit **nguyên tử**; gửi lại cùng `batchId` + cùng payload → trả kết quả đã lưu; cùng `batchId` khác payload → 422 `IDEMPOTENCY_KEY_REUSED`; khóa bản ghi `deviceId:clientRecordId`.
- Khi Phase 23 có danh tính thiết bị: thay kiểm tra fixture bằng assignment hiệu lực tại `measuredAt`; không đổi hợp đồng.

## BD-46 — Không ghi dữ liệu sức khỏe thay người khác (Phase 22)
- `RESOURCES` có cờ `granteeWrite`; mọi tài nguyên = `false`. `AccessPolicy.decide` từ chối `action='write'` của người **không phải chủ dữ liệu** trước khi xét mức grant (`insufficient_level`), nên `read_write` không mở được thao tác ghi nào chưa được duyệt (carry-over #8). Người có quan hệ nhưng bị từ chối → 403 + audit (giới hạn tần suất); người lạ → 404.
- Mở ghi thay người thân cần quyết định BD-11 + thêm tài nguyên có `granteeWrite=true` + test; không làm ở Phase 22.

## BD-47 — Ngữ nghĩa rollup (Phase 22)
- Bucket giờ = giờ UTC; bucket ngày = **ngày địa phương** theo `users.time_zone` (`AT TIME ZONE`, an toàn DST: ngày 23/25 giờ), múi giờ lưu theo dòng. Giấc ngủ gán cho ngày **kết thúc**; `interval_sum` gán cho thời điểm bắt đầu khoảng.
- Mỗi lần ghi/sửa/xóa: xóa rồi tạo lại các bucket bị ảnh hưởng **từ số đo thô** (không cộng dồn) ⇒ thử lại/đồng thời/đến muộn/sửa/xóa không đếm đôi. Khóa tư vấn `rollup:{subject}:{metric}` tuần tự hóa người ghi; sự kiện outbox `health.measurements.changed` (không giá trị) cho worker tính lại idempotent (≤ 120 ngày/lần).
- Bucket không có dữ liệu **không có dòng** (series trả `count=0`, thống kê `null`; không nội suy, không số 0). `used_count` = số dòng `quality<>'poor'`; `poor_count` đếm riêng; `manual_count` để UI đánh dấu điểm nhập tay. Thống kê (`min/max/avg/sum/last`) chỉ trên dòng "dùng được".
- Chất lượng chỉ là siêu dữ liệu kỹ thuật: không suy ra kết luận lâm sàng từ cờ chất lượng.

## BD-48 — Baseline (Phase 22)
- Theo `HEALTH_DATA_ARCHITECTURE` §7, mã `median_28d_v0`, trạng thái `provisional`: trung vị các số đo `good`/`fair` trong 28 ngày gần nhất theo (metric, biến thể); chỉ cho `heart_rate, hrv, blood_pressure, spo2, temperature, stress_index` (không cho cộng dồn/giấc ngủ/cân nặng/đường huyết — chưa có định nghĩa được duyệt).
- **Số ngày tối thiểu** để đủ dữ liệu là quyết định của clinical owner → tham số `HEALTH_BASELINE_MIN_DAYS` **chưa đặt** ⇒ mọi baseline `status='not_available'`, `reason='min_days_not_configured'`; đặt tham số ⇒ `insufficient_data` (< số ngày) hoặc `sufficient`. `low/high` luôn `null`: baseline **không phải khoảng bình thường**, không chẩn đoán.
- Tính lúc đọc (không bảng `personal_baselines`): đơn giản, luôn khớp dữ liệu hiện tại, không cần job đêm; đổi lại mỗi lần gọi quét ≤ 28 ngày số đo thô của người đó (đo ở §Hiệu năng của `PHASE_22_REPORT.md`: ≈ 65 ms với 40 nghìn dòng/chỉ số) — cần bảng/rollup nếu quy mô tăng (Phase 30).

## BD-49 — Biến thể, đơn vị, thời gian, ngưỡng cũ (Phase 22)
- Mỗi metric có **một** đơn vị; đơn vị lạ → 422 `UNSUPPORTED_UNIT`, không quy đổi (mg/dL không được nhận). HRV bắt buộc `method` (`rmssd|sdnn`), đường huyết giữ `context` (`fasting|post_meal|random|unspecified`); series/latest **không trộn** biến thể (nhiều biến thể trong khoảng ⇒ phải chọn `?variant=`).
- Thời gian: lưu UTC (`timestamptz`); input phải có offset RFC 3339; `measured_at` (thời điểm đo) khác `ingested_at` (server); cho phép lệch đồng hồ tương lai 5 phút; lùi 90 ngày (nhập tay, bằng frontend) / 30 ngày (ingest).
- `stale_after_hours` (24 h; cân nặng và đường huyết 168 h) là **tham số hiển thị** tạm thời, không phải ngưỡng lâm sàng; cần sản phẩm xác nhận.
- Giới hạn kỹ thuật = giới hạn vật lý trong `metric_definitions` (không phải khoảng khỏe mạnh): giá trị "bất thường nhưng có thể đo được" vẫn được lưu.

## Câu hỏi mở cần chủ sản phẩm / chuyên gia trả lời
1. BD-11 phạm vi ghi thay người thân.
2. ~~Preset mặc định khi chấp nhận lời mời~~ — **đã quyết ở Phase 21 (BD-38): không cấp gì cho tới khi chủ dữ liệu chọn.** Chủ sản phẩm vẫn có thể đổi.
3. Ai được đổi trạng thái cảnh báo / kết thúc SOS thay người dùng.
4. Thời gian người thân còn xem được vị trí sau khi SOS kết thúc.
5. Giới hạn số thành viên gia đình (màn 24 nói "tối đa 5").
6. Nguồn dữ liệu danh bạ bệnh viện/bác sĩ và rating.
7. Clinical owner cho quy tắc cảnh báo, insight, mô hình nguy cơ, nội dung chương trình, danh sách từ khóa khẩn cấp.
8. Nhà cung cấp SMS, push, LLM, hosting (sau đánh giá pháp lý).
9. Tài liệu phần cứng PUSO Watch (DEVICE_INTEGRATION §12) và BD-14.
10. Quy trình xóa tài khoản và xử lý dữ liệu trong backup (pháp lý L1). *Phase 20 chỉ ghi nhận yêu cầu và ngắt truy cập (BD-33); xóa thật, hủy yêu cầu, thời hạn lưu giữ và bản sao lưu vẫn mở.*
12. Văn bản đồng thuận được duyệt pháp lý cho 6 mục đích (đang là bản nháp version 0, BD-34).
11. Quy trình khôi phục khi mất số điện thoại.
13. Kênh gửi lời mời gia đình (SMS) và xác minh email — cần nhà cung cấp (BD-26, BD-37, BD-38).
14. Đổi image nền (Alpine) hay chấp nhận rủi ro OS Debian chưa vá — xem bảng đăng ký lỗ hổng, `PHASE_21_REPORT.md` §9.

## BD-50 — Hoãn toàn bộ Phase 23 (thiết bị)
- **Quyết định (chủ dự án):** hoãn **toàn bộ** Phase 23 — không có "23A" (phần độc lập phần cứng) hay "23B" (tích hợp thật). Lý do: không có PUSO Watch vật lý, tài liệu phần cứng chính thức (DEVICE_INTEGRATION §12) hay SDK nhà sản xuất.
- **Hệ quả:** (1) triển khai Phase 22 giữ nguyên, kể cả ingest chế độ fixture và `403 DEVICE_NOT_ASSIGNED` mặc định (BD-45); (2) **khóa manifest/xác thực thiết bị ở production giữ nguyên**: `HEALTH_INGEST_FIXTURE_MODE` bị từ chối ở staging/production, không có bảng `devices`, không có đường nào tạo "danh tính thiết bị đáng tin"; (3) không viết giao thức, trình mô phỏng, adapter giả hay thiết kế đoán trước (UUID GATT, gói tin, chữ ký, kiểm tra serial, hiệu chỉnh, OTA); (4) `FamilyMember.device` và `CONSENT_LOCKED` giữ nguyên trạng thái chưa kích hoạt; (5) **BD-14 vẫn MỞ** cho tới khi có tài liệu phần cứng; (6) không đánh số lại phase.
- **Mở lại khi:** có tài liệu phần cứng §12 hoặc trình mô phỏng/SDK của nhà sản xuất **và** BD-14 được quyết. Khi đó thiết kế đã duyệt (DEVICE_INTEGRATION, DATABASE_DESIGN §3.6, API_DESIGN) vẫn là nguồn chuẩn.
- **Một thử triển khai không được giữ:** trong phiên làm việc, một bản nháp "độc lập phần cứng" (migration + module `devices`) đã được viết rồi **hủy** trước commit, và migration thử trên DB dev đã được gỡ (bảng rỗng; `db:status`/`db:drift`/`db:immutable` xanh). Không có gì của bản nháp nằm trong lịch sử git.

## BD-51 — Sổ quy tắc cảnh báo rỗng là trạng thái hợp lệ; máy trạng thái cảnh báo (Phase 24)
- **Quyết định của chủ dự án:** registry quy tắc được duyệt **rỗng** là chấp nhận được; cảnh báo lâm sàng tự động **tắt**; cảnh báo kỹ thuật của thiết bị hoãn cùng Phase 23 (BD-50). Không có quy tắc, không có ngưỡng huyết áp/nhịp tim/SpO₂/đường huyết/nguy cơ đột quỵ nào được viết, seed hay suy ra. Migration không seed hàng nào (có test).
- **Chỉ quy tắc `approved` + `enabled` + chưa `retired` được chạy.** Ràng buộc nằm ở DB: CHECK `enabled ⇒ approved`; quy tắc lâm sàng cần `clinical_owner` + `evidence_ref`; quy tắc đã duyệt **bất biến** (trigger; chỉ `enabled` đổi được và có thể `retired`; `retired` là cuối; chỉ bản nháp xóa được). Vai trò `puso_app` chỉ `SELECT` bảng `alert_rules`: không API nào tạo, duyệt hay sửa quy tắc — việc đó là thao tác của operator qua vai trò migrator, ngoài Phase này.
- **Bộ đánh giá (evaluator) theo `definition.type`:** production đăng ký **0** evaluator (`PRODUCTION_EVALUATORS` đóng băng, rỗng). Quy tắc đã duyệt mà không ai cài evaluator bị **bỏ qua và đếm** (`unsupported`), không đoán. Evaluator giả lập chỉ nằm trong `test/` (mã `synthetic_*`, type `test.*`).
- **Máy trạng thái:** `new → {acknowledged, follow_up, resolved}`, `acknowledged → {follow_up, resolved}`, `follow_up → {resolved}`, `resolved` cuối; còn lại `409 INVALID_STATE_TRANSITION`. Chỉ **chủ dữ liệu** đổi trạng thái (BD-46: người được cấp quyền không ghi). Lịch sử `alert_events` chỉ-thêm (vai trò ứng dụng không UPDATE/DELETE); sự thật của cảnh báo (rule, version, cửa sổ dữ liệu, bằng chứng) không sửa được sau khi tạo.
- **Dedup/cooldown/đồng thời:** một cảnh báo **mở** cho mỗi (đối tượng, quy tắc, điều kiện) — partial unique index; cooldown theo quy tắc tính từ lần phát cuối (kể cả đã đóng); khóa advisory theo (đối tượng, quy tắc, điều kiện) làm việc kiểm tra cooldown + chèn thành một quyết định nguyên tử. 12 lần tạo đồng thời ⇒ đúng 1 cảnh báo và 1 sự kiện outbox.
- **Người nhận:** chốt lúc tạo (chủ dữ liệu + người đang có scope `alerts`); **quyền xem được kiểm lại ở mỗi lần đọc** (thu hồi/rút đồng thuận ẩn cảnh báo ngay; cấp lại hiện lại). "Đã đọc" là theo từng người, kể cả người được cấp quyền sau khi cảnh báo đã tạo.
- **Phiên bản quy tắc:** mỗi version là một hàng; cảnh báo giữ `rule_id` của version đã tạo ra nó; version mới không bị cảnh báo mở của version cũ chặn.

## BD-52 — Thông báo: tạo ≠ gửi ≠ xác nhận; hộp thư in-app là thật (Phase 24)
- Ba sự thật tách biệt: **tạo** (`notifications`), **gửi** (`notification_deliveries`, theo kênh), **xác nhận** (`read_at`, của người nhận). Trạng thái gửi: `queued`, `sent`, `failed`, `suppressed` (tùy chọn của người nhận/giờ yên lặng), `not_supported` (kênh không có nhà cung cấp — thêm vào CHECK so với thiết kế, BD-57). **Không có `delivered`**: không có gì xác nhận điện thoại đã nhận.
- **In-app là bản ghi trong DB**, không phụ thuộc hàng đợi (test: tạo, rồi dừng mọi worker, hộp thư vẫn đọc được). Giao in-app = đã lưu (`sent`, 1 lần). Tạo thông báo cùng giao dịch với thay đổi nghiệp vụ gây ra nó.
- **Idempotent:** `UNIQUE (recipient, source_key)`; cùng sự kiện nguồn (redelivery, retry sau crash, hai worker) ⇒ không tạo lần hai (test 10 lần đồng thời ⇒ 1 hàng).
- **Không lưu văn bản:** hàng chỉ có `template_code` + id; **tiêu đề/nội dung dựng lúc đọc** từ mẫu với tên hiện tại, nên không có PHI/giá trị đo/vị trí/số điện thoại trong thông báo (test). Mọi mẫu SOS ghi rõ "PUSO không tự gọi cấp cứu".
- **Quyền lúc đọc:** thông báo có `about_subject_id` + `about_scope`; người nhận chỉ thấy khi **bây giờ** vẫn có (đối tượng, scope) trong `effectiveAccess`, hoặc (scope giả `emergency_contact`) vẫn là liên hệ đã liên kết. Thu hồi/rút đồng thuận/đình chỉ/xóa chờ ⇒ ẩn ngay; hàng không bị xóa.
- **Tùy chọn:** `inApp` (mặc định bật), `push`, `sms` (mặc định tắt), giờ yên lặng theo múi giờ người nhận (qua nửa đêm được). Tắt in-app im lặng thông báo thường nhưng **không** SOS hay thông báo bảo mật. SOS (`priority emergency`) không bị giờ yên lặng chặn.
- **Biên giới kênh ngoài:** `ChannelAdapter` (`push`, `sms`); mặc định `UnavailableChannelAdapter` trả `not_supported`. Adapter ném lỗi ⇒ `failed` (chỉ lưu tên lớp lỗi, không thông điệp nhà cung cấp) và **không** hoàn tác thông báo đã lưu; job quét mỗi 60 s thử lại `failed` tới 3 lần (không đụng `not_supported`/`suppressed`). `PUT /me/push-tokens/{token}` **không triển khai** (không có nhà cung cấp, không bảng). Adapter SMS log vẫn bị cấm ở staging/production (BD-26) và không được dùng để tuyên bố giao.
- **Lưu giữ:** thông báo 180 ngày (xóa cả `notification_deliveries` theo cascade) — con số là mặc định kỹ thuật cần sản phẩm xác nhận.

## BD-53 — Vòng đời SOS và mô hình người nhận (Phase 24)
- **Máy trạng thái (mọi chuyển là hành động của chính chủ):** `create → countdown`; `activate → active`; `cancel` từ `countdown` hoặc `active`; `resolve` chỉ từ `active`; `cancelled`/`resolved` cuối. Mỗi người **tối đa một** sự kiện mở (partial unique index): tạo đồng thời ⇒ 1×201 + n×409; kích hoạt đồng thời ⇒ 1×200 + n×409. Người được cấp quyền gọi cancel/resolve/location nhận 403 (BD-46); người lạ nhận 404.
- **`dispatchStatus` luôn `not_supported`** (BD-13) — hằng số trong tầng view, kể cả khi DB bị sửa tay (test). Timeline ghi `dispatch_not_supported` ngay khi kích hoạt. Không có câu chữ nào nói đã gọi/gửi cấp cứu (test trên mẫu thông báo).
- **Người nhận = hợp của hai thứ khác nhau:** (1) người đang có grant `sos` (`AccessPolicy.granteesFor`, tôn trọng hết hạn/thu hồi/rút đồng thuận); (2) **liên hệ khẩn cấp đã liên kết** (đã khai `linkedUserId`, cả hai tài khoản `active`, còn quan hệ gia đình hoạt động). **Quan hệ gia đình một mình không đủ; scope khác (vd. `vitals`) không đủ; kích hoạt SOS không cấp grant nào; số điện thoại một mình không đủ.** Danh sách chốt vào `emergency_recipients` lúc kích hoạt; quyền đọc **tính lại ở mỗi lần đọc**.
- **Người nhận chỉ-liên-hệ** (không grant) đọc được sự kiện ở dạng giới hạn: **không có vị trí**, không có thẻ y tế; được **xác nhận** đã biết. Người có grant `sos` thấy vị trí (khi còn đồng thuận). Người nhận không thấy `detail` của timeline và không thấy `recipients`.
- **Thao tác bổ sung ngoài hợp đồng gốc:** `POST /emergency/events/{id}/acknowledge` — hợp đồng có `contact_acknowledged` trong timeline nhưng không có cách tạo ra nó. **Cần chủ dự án xác nhận** (BD-57).
- **Đếm ngược:** mặc định 3 giây (khớp màn 13a), 0–30. **Không tự hủy** đếm ngược bị bỏ quên — người dùng phải hủy; người khác không thấy sự kiện đang đếm ngược (chưa công bố). Sự kiện đã kết thúc còn đọc được 24 giờ với người nhận (đề xuất; cần xác nhận — câu hỏi mở #4).
- **Worker (`emergency.event.activated`):** một giao dịch, khóa hàng sự kiện; tạo thông báo in-app mỗi người nhận (source key `em:<id>:activated`) và dòng timeline `contact_notified` (`detail: in_app`); liên hệ **ngoài** (không phải tài khoản PUSO) không liên lạc được ⇒ `contact_notify_failed` (`sms_not_supported`) — không bao giờ ghi "đã gửi". Sự kiện đã hủy/kết thúc trước khi worker chạy ⇒ không thông báo. Crash giữa chừng ⇒ rollback toàn bộ, retry hoàn tất đúng một lần (test). `emergency.event.ended` chỉ báo cho người **đã được báo** lúc kích hoạt.
- **Không yêu cầu PUSO Watch;** `trigger: 'device'` ⇒ 422 (không có tích hợp thiết bị — Phase 23 hoãn).

## BD-54 — Vị trí khẩn cấp và thẻ y tế (Phase 24)
- **Vị trí:** chỉ gửi khi SOS `active`, chỉ chủ gửi, **cần đồng thuận `emergency_location` hiện hành** (403 `CONSENT_REQUIRED` nếu không; thiếu vị trí **không chặn** kích hoạt); kiểm tra biên (±90/±180, độ chính xác ≥ 0, thời điểm không ở tương lai > 5 phút, không trước lúc bắt đầu > 60 s); mỗi lần gọi là **một điểm do ứng dụng chọn gửi** và thay điểm trước — không theo dõi liên tục, không bịa. Hiển thị cho chủ và người có grant `sos`, chỉ khi `active` và đồng thuận còn hiệu lực. **Rút đồng thuận ⇒ xóa tọa độ đã lưu cùng giao dịch** (hook `ConsentWithdrawalHooks`) và chặn lưu thêm. Tọa độ **không** vào audit/log. Sự kiện đã kết thúc bị xóa tọa độ sau **30 ngày** (job; con số cần xác nhận).
- **Thẻ y tế (`GET /members/{id}/medical-card`):** chỉ gồm thứ người dùng **tự khai** ở Phase 20 (họ tên, ngày sinh, nhóm máu, bệnh nền, dị ứng) và danh sách liên hệ khẩn cấp của họ; **không bịa, không suy luận, không "đã xác minh"**. Thuốc `[]` tới Phase 25; nhà cung cấp ưa thích `null` tới Phase 26; `medicalHistoryDeclaration` (`not_provided|none_known|provided`, mở rộng cộng thêm) phân biệt "chưa khai" với "khai không có". **Không công khai:** chủ, hoặc người có grant `sos`; bệnh nền/dị ứng cần thêm `records` (nếu không: `[]` + `redacted: ['records']`). Đọc thẻ người khác được ghi vào nhật ký truy cập của chủ.
- **Liên hệ khẩn cấp:** tối đa 5, chuẩn hóa E.164, số trùng/số của chính mình/ưu tiên trùng ⇒ 422; thay cả danh sách nguyên tử; id từ danh sách của người khác bị bỏ qua. `linkedUserId` chỉ nhận cho tài khoản `active` **đã có quan hệ** với chủ; mọi trường hợp khác (không tồn tại, lạ, không hoạt động, chính mình) trả **cùng một lỗi** — không là oracle dò tài khoản. Không có SMS thật.

## BD-55 — Ưu tiên hàng đợi và giám sát (Phase 24)
- Sự kiện `emergency.*` đi **hàng đợi riêng `emergency-events` + worker riêng** (concurrency 4, 12 lần thử); relay outbox **ưu tiên nhận hàng `emergency.%` trước** ở mỗi lượt. Đo bằng tải tổng hợp: sau 240 sự kiện thường (mỗi cái 150 ms, 8 song song ≈ 4,5 s) một sự kiện khẩn được xử lý sau ≈ 0,12 s, khi sự kiện thường chưa chạy cái nào — **đo trên máy dev, không phải SLA**.
- **Giám sát** (`QueueMonitor`; worker log mỗi 60 s và `GET 127.0.0.1:$WORKER_HEALTH_PORT/internal/queue-stats`; chỉ số đếm/tuổi, không payload): `puso_queue_waiting|active|retrying|failed{queue}`, `puso_queue_oldest_waiting_age_seconds{queue}`, `puso_queue_processing_ms_avg|max{queue}` (50 job gần nhất), `puso_outbox_unpublished{class}`, `puso_outbox_oldest_unpublished_age_seconds{class}` (`class` = `emergency|other`). Chưa có thư viện metrics/ngưỡng báo động/dashboard (Phase 31).

## BD-56 — Thông báo bảo mật khi tái sử dụng refresh token (Phase 24, mục M-4 hoãn từ Phase 19)
- `SessionsService.revoke()` với lý do `reuse_detected` phát `security.session.reuse_detected` (outbox, cùng giao dịch với việc thu hồi) ⇒ worker tạo **một** thông báo `security.refresh_reuse` (nhóm `system`, ưu tiên `high`, không tắt được bằng tùy chọn in-app). Source key theo id phiên: nhiều lần phát lại token cũ ⇒ vẫn một thông báo (test). Thông báo **không chứa token, id phiên hay chi tiết thiết bị**; chỉ chủ tài khoản đọc được (cần đăng nhập lại vì phiên đã bị thu hồi).

## BD-57 — Sai khác của Phase 24 so với thiết kế/hợp đồng (cộng thêm; cần xác nhận)
1. **OpenAPI:** thêm `POST /emergency/events/{eventId}/acknowledge` (không có trong hợp đồng gốc); thêm giá trị timeline `contact_acknowledged`, `dispatch_not_supported`; `recipients[].channels[]`; `MedicalCard.medicalHistoryDeclaration`; thêm phản hồi 403/404/409/422 cho các thao tác. `PUT /me/push-tokens/{token}` **không** `x-implemented`.
2. **DB:** `notification_deliveries.status` thêm `not_supported`; `notifications.source_key` + `UNIQUE(recipient, source_key)`; `notification_preferences.channels` lưu dạng API `{inApp,push,sms}`; `alert_rules` thêm `enabled`, `retired_at` + trigger bất biến; `emergency_events` thêm `countdown_ends_at`, `resolution_outcome`, `resolution_note`; timeline thêm `detail`; bảng mới `emergency_recipients`. Cột `dispatch_status` giữ các giá trị thiết kế tương lai nhưng API luôn trả `not_supported`.
3. **Ánh xạ:** severity `monitor→info`, `attention|recommended_checkup→attention`, `urgent|emergency→urgent`; `kind clinical→clinical_rule`; timeline `location_captured→location_shared`; trigger `manual→app_confirm`; `trigger:'device'` ⇒ 422.
4. **Câu hỏi mở cho chủ dự án** (xem cuối `PHASE_24_REPORT.md`): xác nhận `acknowledge`; người nhận chỉ-liên-hệ đọc sự kiện (giới hạn, không vị trí); cửa sổ đọc 24 giờ sau khi kết thúc; mặc định đếm ngược 3 s và không tự hủy; hạn lưu giữ 180 ngày/30 ngày; thẻ y tế cho liên hệ không có grant (hiện **không**); ai được xử lý cảnh báo/kết thúc SOS thay người dùng (câu hỏi #3 cũ, hiện **chỉ chủ**).

### Phụ lục rà soát Phase 25 cho BD-57 (10 quyết định MVP đã được chủ dự án duyệt)
Chủ dự án đã duyệt 10 điểm dưới đây; Phase 25 **đối chiếu từng điểm với code và test** thay vì tin báo cáo cũ. Báo cáo gốc `PHASE_24_REPORT.md` giữ nguyên; kết quả rà soát nằm ở phụ lục cuối file đó.

| # | Quyết định đã duyệt | Kết quả đối chiếu | Sửa |
|---|---|---|---|
| 1 | Chấp nhận thao tác `acknowledge` (cần xác minh quyền/hợp đồng) | Có `x-implemented` với 2xx được kiểm; chỉ người **đã được báo** (đã chốt trong `emergency_recipients`) gọi được, người lạ 404, SOS không `active` 409 | Không |
| 2 | Liên hệ khẩn cấp không có grant thì **không** đọc thẻ y tế | Đúng ở code (`medical_card` cần scope `sos`); **chưa có test riêng cho liên hệ đã liên kết** | Thêm test (`BD-57 verification #2`) — liên hệ đọc được sự kiện giới hạn nhưng thẻ y tế và thuốc ⇒ 403 |
| 3 | Đếm ngược mặc định 3 s, người dùng hủy được trước kích hoạt | Đúng (`DEFAULT_COUNTDOWN_SECONDS = 3`, test Phase 24) | Không |
| 4 | Không tự hủy SOS | Không có job/đường code nào hủy hoặc kích hoạt tự động; `countdown` bị bỏ quên vẫn là `countdown` | Thêm test (#4) |
| 5 | Xác nhận **không** kết thúc/giải quyết SOS | `acknowledge` chỉ ghi `acknowledged_at` + dòng timeline; trạng thái vẫn `active` | Thêm test (#5/#10) |
| 6 | Cửa sổ đọc sau SOS 24 giờ **cấu hình được**, tùy quyền/đồng thuận hiện hành | **Sai khác:** là hằng số `RECENTLY_ENDED_MS` (không cấu hình được). Quyền vẫn tính lại mỗi lần đọc (đúng) | **Sửa:** `EMERGENCY_READ_WINDOW_HOURS` (mặc định 24, 1–168); test (#6) gồm thu hồi grant trong cửa sổ |
| 7 | 180 ngày thông báo / 30 ngày vị trí chỉ là đề xuất cấu hình | **Sai khác:** là hằng số, và job xóa chạy **vô điều kiện** hằng đêm | **Sửa:** `NOTIFICATION_RETENTION_DAYS`, `EMERGENCY_LOCATION_RETENTION_DAYS` cấu hình được; ghi rõ "tạm thời" |
| 8 | Không kích hoạt xóa không hoàn tác ở production khi chưa có yêu cầu pháp lý/lưu giữ được duyệt | **Sai khác:** như #7 — xóa thông báo và tọa độ SOS đã bật mặc định | **Sửa:** `PURGE_NOTIFICATIONS_ENABLED` và `PURGE_EMERGENCY_LOCATIONS_ENABLED` **mặc định `false`**: job vẫn chạy nhưng không làm gì. Bật là hành động có chủ đích của operator |
| 9 | Chỉ chủ tài khoản kết thúc SOS / xử lý cảnh báo | Đúng (BD-46; test Phase 24: người được cấp quyền gọi cancel/resolve ⇒ 403) | Không |
| 10 | Người nhận được phép xác nhận đã nhận, không ngụ ý cứu hộ/điều phối | Đúng: timeline `contact_acknowledged`; `dispatchStatus` luôn `not_supported`; mẫu thông báo không có câu "đã gọi/gửi" | Thêm kiểm tra chuỗi trong test (#5/#10) |

- **Không đổi:** purge kỹ thuật (OTP 24 giờ, phiên 90 ngày, outbox đã xuất bản 7 ngày, idempotency) vì không phải dữ liệu y tế; xóa tọa độ khi **rút đồng thuận** (do người dùng yêu cầu) vẫn hoạt động.
- **Hệ quả:** thông báo và tọa độ SOS tích lũy cho tới khi chủ dự án duyệt yêu cầu lưu giữ — được ghi là rủi ro vận hành (tăng kích thước bảng), không phải lỗi.

## BD-58 — Lưu trữ tệp và quét virus (Phase 25)
- **MinIO cho dev/test, S3-compatible.** MinIO không còn phát hành image chính thức dùng được (`minio/minio` bị từ chối pull; Quay trả 401), nên dev dùng image **Chainguard `cgr.dev/chainguard/minio` ghim theo digest** trong `docker-compose.yml`. **Chỉ dev/test**; staging/production dùng dịch vụ S3-compatible do chủ dự án chọn (chưa mua/cấp phát). Ứng dụng chỉ phụ thuộc giao diện `ObjectStore` (HEAD/GET/PUT/DELETE/presign).
- **Client SigV4 tự viết (~100 dòng), không dùng AWS SDK:** tránh kéo hàng trăm gói phụ thuộc vào audit production (`npm audit --omit=dev` giữ 0) và vào image; được kiểm chứng với MinIO thật. Khóa đối tượng luôn do server sinh (`quarantine/<uuid>` → `clean/<uuid>`), `assertSafeKey` kiểm lại ở mọi thao tác ⇒ không path traversal/thay khóa.
- **Bucket riêng tư**, khóa tách hai vùng: `quarantine/` (chưa quét) và `clean/` (đã duyệt). Presigned PUT ràng buộc đúng `Content-Type` + `Content-Length` đã ký; hết hạn 300 s (cấu hình); không có thông tin xác thực nào ra ngoài.
- **ClamAV `clamd` chạy cục bộ** (container, digest ghim), INSTREAM qua TCP — **không** dịch vụ quét bên ngoài. Cơ sở dữ liệu chữ ký tự cập nhật bằng `freshclam` trong container (volume `clamdb`); production phải giám sát tuổi chữ ký (hạng mục Phase 31). Nhãn "clean" nghĩa là "không khớp chữ ký đã biết lúc quét", **không** là bằng chứng an toàn.
- **Vòng đời bền vững (`file_objects.scan_status`):** `pending_upload → pending_scan → scanning → clean | infected | failed`, và `deleted`. **Fail-closed:** chỉ `clean` mới tải được; scanner/storage hỏng, kết quả lạ, worker chết ⇒ không bao giờ `clean` (thử lại có backoff, quá `FILE_SCAN_MAX_ATTEMPTS` ⇒ `failed`). Nhận việc là một `UPDATE` nguyên tử (`pending_scan → scanning`) ⇒ job trùng không làm gì; job `scanning` quá hạn lease được trả về `pending_scan`, job bị mất được thông báo lại (`recoverStuckScans`). DB cưỡng chế: `clean` cần `sha256`, loại phát hiện, thời điểm quét **và** khóa `clean/` (CHECK).
- **Thứ tự quét:** antivirus **trước** mọi phân tích khác; sau đó kiểm tra magic bytes so với MIME khai báo (PDF/JPEG/PNG), cấu trúc JPEG/PNG, **gỡ metadata EXIF/XMP/text của ảnh**, ghi bản sao vào `clean/`, đổi trạng thái trong DB, rồi xóa bản quarantine (best effort; bản còn sót không bao giờ được phục vụ). **Hạn chế đã biết:** PDF lưu nguyên (có thể chứa nội dung chủ động) — chỉ tải xuống dạng attachment; EICAR chỉ được ClamAV nhận diện khi là **toàn bộ** tệp (nhúng trong PDF không bị phát hiện), nên EICAR dùng để kiểm tra "antivirus còn sống", không phải bằng chứng quét PDF.
- **Dọn upload bỏ dở ≠ lưu giữ y tế (BD-57 #8):** chỉ xóa object `quarantine/` của upload **chưa bao giờ được hồ sơ nhận**, quá `FILE_ABANDONED_UPLOAD_HOURS` (24 giờ); hàng DB chuyển `deleted` (giữ dấu vết). Không job nào xóa hồ sơ hoặc tệp đã duyệt.
- **Nhất quán PostgreSQL ↔ object storage:** (a) hoàn tất upload xác minh bằng HEAD (tồn tại + đúng kích thước) chứ không tin client; (b) mọi thay đổi trạng thái là một giao dịch DB có điều kiện trạng thái; (c) thứ tự quét "ghi `clean/` → đổi DB → xóa quarantine" nên crash giữa chừng chỉ để lại **rác** (không bao giờ một hàng `clean` trỏ tới object chưa tồn tại); (d) object `clean/` biến mất ⇒ tải xuống 409, không URL; (e) storage hỏng ⇒ 503 `STORAGE_UNAVAILABLE` trung thực. **Sao lưu:** DB và bucket phải sao lưu **cùng nhau**; DB khôi phục mà thiếu object ⇒ tệp không tải được (409), không mất bảo mật.
- **Chưa có:** quét lại định kỳ khi chữ ký mới ra; chính sách vòng đời bucket/versioning/mã hóa SSE (cấu hình nhà cung cấp, Phase 30/31); tải xuống qua proxy.

## BD-59 — Tải xuống bằng presigned URL (Phase 25)
- **Quyền được kiểm bằng `AccessPolicy` ở MỖI lần xin URL** (scope `records`, tính lại từ PostgreSQL), rồi mới đến trạng thái quét: chỉ `clean` có URL; `infected`/`failed` ⇒ 410 `FILE_BLOCKED`; chưa xong ⇒ 409 `FILE_NOT_READY`. URL GET sống `FILE_DOWNLOAD_URL_TTL_SECONDS` = 60 s, ép `Content-Disposition: attachment`, tên tệp đã làm sạch. URL **không** được ghi vào audit/log (audit chỉ có `ttlSeconds`).
- **Rủi ro còn lại (đã chấp nhận, ghi tài liệu):** presigned URL **không thể thu hồi** — URL đã cấp vẫn dùng được tới khi hết hạn (tối đa 60 s) dù grant bị thu hồi ngay sau đó (test `revocation` chứng minh cả hai nửa: URL mới bị từ chối, URL cũ vẫn chạy). URL bị chuyển tiếp trong 60 s cũng dùng được bởi người khác.
- **Phương án proxy (API stream tệp) đã đánh giá, chưa chọn:** loại bỏ khoảng hở thu hồi và cho phép kiểm quyền từng byte, nhưng đẩy băng thông tệp (≤15 MiB) qua tiến trình API, cần backpressure/giới hạn đồng thời và thay đổi hợp đồng (`FileLink` hiện là URL). Giữ presigned 60 s cho MVP; mở lại nếu mô hình đe dọa yêu cầu thu hồi tức thì (THREAT_MODEL §Phase 25).

## BD-60 — Mô hình thuốc (Phase 25)
- **Đúng trường của hợp đồng gốc, không thêm lâm sàng:** `name`, `dose` (**một chuỗi tự do**, không tách hàm lượng/đơn vị/đường dùng — hợp đồng không có), `instructions`, `times[]` (`HH:MM`), `startDate`, `endDate`, `active`, `source`. Giá trị không biết ⇒ `null`, không đoán. `source` luôn `user_entered` (tự khai); `verified_prescription` tồn tại ở enum nhưng **không có đường nào đặt nó** (không có đơn thuốc/nhà cung cấp). Không có danh mục thuốc, đơn thuốc, khuyến nghị liều, thay thế hay tương tác thuốc.
- **Lịch:** chỉ **hằng ngày**, 0–12 mốc giờ/ngày, giờ treo tường theo **múi giờ của người dùng lúc tạo** (ảnh chụp `medications.time_zone`; ngày địa phương lưu cùng mỗi lần uống). `times: []` = không có lịch (vd. dùng khi cần): **không sinh liều, không vào tính tuân thủ**. Lịch theo thứ trong tuần/khoảng cách ngày/khi cần **không hỗ trợ và không mô phỏng** (cột `days_of_week` bị CHECK cố định là cả tuần). DST: giờ không tồn tại ⇒ dời sang sau khoảng nhảy; giờ lặp ⇒ lần đầu.
- **Đổi lịch/ngừng:** hàng lịch cũ đóng (`effective_until = now`), lịch mới mở; **lần uống đã tới hạn hoặc đã ghi không bao giờ bị sửa hay xóa**; chỉ xóa lần uống tương lai chưa ai chạm (`status scheduled`, chưa có revision). Ngừng thuốc (`active:false`) giữ lịch sử; muốn đổi lịch phải kích hoạt lại (409 nếu không); kích hoạt lại trả lịch cuối cùng. Mỗi thay đổi có `medication_revisions` (chỉ-thêm) và audit **không chứa tên thuốc, liều, hướng dẫn**.
- **Ghi cho người khác:** không. Chỉ **chủ** tạo/sửa thuốc và ghi liều (BD-46); grant `meds` chỉ cho **đọc**. Người nhà ghi hộ cần quyết định riêng của chủ dự án (BD-11 vẫn mở).
- Giới hạn lạm dụng (không phải lâm sàng): 50 thuốc đang dùng/người.

## BD-61 — Liều uống và công thức tuân thủ 14 ngày (Phase 25)
- **Từ vựng đúng hợp đồng:** `scheduled | taken | skipped | missed`. "Chưa đến hạn" **không phải trạng thái lưu**: là `scheduled` với `scheduledAt` ở tương lai. Người dùng chỉ đặt được `taken`, `skipped`, hoặc trả về `scheduled`; **`missed` chỉ do hệ thống** (job quét mỗi 60 s) khi quá `MEDICATION_MISSED_AFTER_MINUTES` = **120 phút** (tham số sản phẩm chưa được xác nhận).
- **`missed` = "không có xác nhận trong cửa sổ", KHÔNG phải bằng chứng đã không uống.** Người dùng vẫn xác nhận `taken`/`skipped` sau đó như một **hiệu chỉnh có ghi vết** (`dose_event_revisions` chỉ-thêm: trạng thái trước/sau, người thực hiện — `user`/`system`, thời điểm). Không sửa im lặng. Xác nhận lặp y hệt không tạo revision; xác nhận đồng thời được tuần tự hóa bằng khóa hàng (lịch sử luôn là chuỗi liên tục).
- **Xác nhận sớm** tối đa `MEDICATION_EARLY_CONFIRM_MINUTES` = 60 phút trước giờ (tham số tạm); sớm hơn ⇒ 409 `INVALID_STATE_TRANSITION`. `takenAt` do người dùng khai được giữ nguyên (không ở tương lai > 5 phút, không sớm hơn 24 giờ trước giờ hẹn); không bao giờ ghi vào audit.
- **Công thức (xuất hiện trong mọi phản hồi `formula`):** `rate = taken / (taken + missed)` trên cửa sổ **14 ngày lịch địa phương kết thúc hôm nay** (có thể truyền `from`/`to` để đổi), theo múi giờ của người dùng.
  - `taken` = lần uống đã xác nhận đã uống; `missed` (hiển thị `unconfirmed`) = quá cửa sổ mà không xác nhận.
  - **Loại khỏi mẫu số:** `skipped` (chủ động bỏ qua), `pending` (đã tới hạn nhưng còn trong cửa sổ xác nhận), `upcoming` (chưa tới hạn — **tương lai không bao giờ là "bỏ lỡ"**), thuốc không có lịch / ngừng sau đó (chỉ các lần đã sinh trước khi ngừng được tính), lần uống không tồn tại trước khi lịch có hiệu lực.
  - **Mẫu số 0 ⇒ `rate: null`**, không bao giờ 0 hay 100%. Phản hồi luôn kèm `taken, scheduled(=taken+missed), skipped, unconfirmed, pending, upcoming, windowDays, timeZone, byDay[]` để giải thích con số.
  - **Không có ngưỡng "tốt/xấu"** nào được đặt ra. Test dùng số liệu **tính tay độc lập** (18 uống, 3 bỏ qua, 5 không xác nhận, 1 chờ, 1 chưa tới ⇒ 18/23).
- **Nhắc uống:** dùng lại pipeline thông báo Phase 24 (`medication.reminder`, nhóm `medication`, nội dung dựng lúc đọc, chỉ cho chính người dùng); **một nhắc/lần uống** (`source_key = dose:<id>:reminder` + cột `reminded_at`); không nhắc lần đã `taken/skipped/missed`, thuốc đã ngừng, hay lần đã bị xóa do đổi lịch; xác nhận liều ⇒ đánh dấu đã đọc nhắc. Chỉ **in-app**: không SMS/push thật; **không** tuyên bố đã tới người dùng hay đảm bảo tuân thủ. Tắt được bằng `MEDICATION_REMINDERS=false`.
- **Sinh liều:** job mỗi 10 phút (+ ngay khi tạo/sửa) sinh `MEDICATION_GENERATE_DAYS` = 7 ngày tới, idempotent (`UNIQUE (medication_id, scheduled_for)` + `ON CONFLICT DO NOTHING`); backfill tối đa 14 ngày nếu worker ngừng (**dừng worker quá 14 ngày làm mất các lần uống chưa sinh** — ghi nhận, Phase 30/31).

## BD-62 — Hồ sơ y tế và tệp đính kèm (Phase 25)
- **Hợp đồng gốc chỉ có:** danh sách/chi tiết hồ sơ, xin presigned PUT, tạo hồ sơ từ tệp đã tải, URL tải. **Không có sửa, xóa hay "gỡ tệp đính kèm"** — Phase 25 **không bịa** chúng và không đặt chính sách lưu giữ; thiếu thao tác sửa/xóa là **khoảng trống được ghi nhận** chờ yêu cầu pháp lý/lưu giữ (BD-57 #8). Bảng `health_records`/`file_objects` không cấp `DELETE` cho vai trò ứng dụng.
- **Nguồn gốc:** hồ sơ tạo qua API luôn `origin: user_upload`, `verification: unverified` (CHECK ở DB: `user_upload ⇒ unverified`). `verified_record`/`device` tồn tại trong enum nhưng không có đường ghi (không có phía nhà cung cấp, không tích hợp bệnh viện). Không có chẩn đoán, trích xuất hay diễn giải nội dung tệp (không AI).
- **Ghi:** chỉ chủ (BD-46). Người được cấp `records` (kể cả `read_write`) đọc/tải được nhưng upload/tạo ⇒ 403. Quan hệ gia đình không phải quyền. Id hồ sơ/tệp/upload của người khác ≡ id không tồn tại (404 cùng mã lỗi) ⇒ chống IDOR/BOLA.
- **Chống lạm dụng:** tối đa 20 upload chưa hoàn tất/giờ/người (429 + `Retry-After`); loại cho phép PDF/JPEG/PNG, ≤ 15 MiB (413/415); tên tệp chỉ để hiển thị, đã làm sạch, **không bao giờ** dùng dựng khóa/đường dẫn; phần mở rộng phải khớp MIME khai báo.
- **Audit (chỉ-thêm, bền cả khi từ chối):** `file.upload.initiated`, `record.created`, `file.scan.completed` (kết quả), `record.file.download_authorized` (chỉ `ttlSeconds`), đọc chéo người dùng, từ chối. **Không** ghi tên tệp, khóa, URL, tiêu đề/nhà cung cấp hay nội dung.

## BD-63 — Thẻ y tế khẩn cấp có thuốc đang dùng (Phase 25)
- `medications` của thẻ y tế (màn 13/13c) = các thuốc **đang dùng** (`active`) của chủ, `{name, dose}` đúng như đã nhập. **Chủ đọc luôn**; người khác cần thêm scope **`meds`** (chỉ grant `sos` không đủ — cùng nguyên tắc với bệnh nền/dị ứng cần `records`); thiếu ⇒ `[]` và `redacted` chứa `meds`. Liên hệ khẩn cấp **không có grant** vẫn không đọc được thẻ (BD-57 #2). Thuốc đã ngừng không hiển thị.

## BD-64 — Danh bạ chăm sóc và dữ liệu giả lập tách biệt production (Phase 26)
- **Danh bạ thật khởi đầu RỖNG.** Migration không seed cơ sở, bác sĩ, lịch hay chương trình. Một dòng thật (`source='puso_entered'`) bắt buộc có `verified_by` + `verified_at` (CHECK) — không có nguồn đã xác minh thì không có dòng. Rỗng là câu trả lời hợp lệ (`items: []`).
- **Fixture giả lập** (`source='synthetic_fixture'`) chỉ hiện khi `CATALOG_FIXTURE_MODE=true`; kiểm tra môi trường **từ chối** bật nó ở staging/production, và mọi truy vấn lọc theo cờ này (không chỉ danh sách: chi tiết, đặt lịch, đăng ký chương trình, yêu cầu dữ liệu của cơ sở đều coi fixture là không tồn tại khi cờ tắt).
- `rating` luôn `null` (không có nguồn đánh giá), `distanceKm` chỉ tính khi có tọa độ cả hai phía (haversine), ngược lại `null`. Lịch trống: `source: none` + `slots: []` — không bịa lịch (`provider_feed` dành cho nguồn đối tác tương lai, hiện không có gì ghi vào).

## BD-65 — Lịch hẹn là YÊU CẦU, không phải xác nhận (Phase 26)
- Tạo lịch ⇒ `pending`. Không có phía cơ sở y tế (không tích hợp bệnh viện, BD-69) nên **không có đường nào** `confirmed/declined/completed/no_show`; trigger `appointment_state_guard` ở DB chặn mọi chuyển trạng thái sai kể cả SQL trực tiếp. Chủ thể chỉ có thể hủy hoặc đổi giờ (đổi giờ ⇒ về `pending`).
- Cơ sở `accepts_online_booking=false` (mặc định) ⇒ không nhận yêu cầu (`SLOT_UNAVAILABLE`). Bác sĩ **đã có** slot nhập tay ⇒ chỉ được yêu cầu đúng slot đó (`SLOT_UNAVAILABLE` nếu khác); bác sĩ **chưa có** slot ⇒ chỉ là yêu cầu giờ mong muốn, không bịa giờ kết thúc.
- Đặt trùng slot: chỉ mục unique một phần `(doctor_id, starts_at) WHERE status IN ('pending','confirmed')` ⇒ một thành công, một `SLOT_TAKEN` (409), kể cả hai request đồng thời; trùng yêu cầu của cùng người ⇒ `CONFLICT`. Hủy trả slot.
- Chỉ chủ thể ghi (BD-46); người thân có scope `appointments` chỉ đọc. `shareScopes` khác rỗng bị **từ chối 422** (chia sẻ dữ liệu cho cơ sở cần đường dữ liệu của BD-69, không bị nuốt âm thầm). `follow-up` chỉ đến từ phía cơ sở: hiện luôn `source: none`, `items: []`.

## BD-66 — Báo cáo, snapshot bất biến và link chia sẻ (Phase 26)
- Báo cáo **live** tính theo yêu cầu, không lưu. **Snapshot** (`POST /reports`) lưu một lần, `puso_app` chỉ có SELECT/INSERT; mỗi mục ghi **dữ liệu của ai** và **scope nào**. Tối đa 366 ngày, 50 snapshot/ngày.
- **Mọi lần đọc snapshot (chủ hoặc người cầm link) lọc lại theo quyền HIỆN TẠI của chủ, từng mục**; mục không còn quyền bị bỏ và liệt kê trong `excluded` (có công bố, không giấu). Snapshot không bao giờ sống lâu hơn quyền đã thu hồi.
- Tuân thủ thuốc trong báo cáo dùng **cùng** `AdherenceService` với endpoint (BD-61): `taken/(taken+missed)`, `null` + ghi chú khi mẫu số 0; mục thiếu dữ liệu ghi `available:false` + `note`.
- **Chỉ link** (`recipientType=link`), **chỉ báo cáo `personal`** của chính chủ (báo cáo gia đình chứa dữ liệu người khác). `user`/`provider` ⇒ 422 (không có bề mặt đọc "được chia sẻ với tôi" hay principal cơ sở). Token 256-bit ngẫu nhiên, **chỉ lưu SHA-256**, URL trả **một lần**; POST **không** dùng `Idempotency-Key` (sổ idempotency sẽ giữ bí mật). Tối đa 90 ngày, 50 link hoạt động/người. Đọc công khai: không rõ/đã thu hồi ⇒ 404 (không phân biệt), hết hạn ⇒ 410 `SHARE_EXPIRED`, chủ bị khóa/xóa ⇒ 404, giới hạn tốc độ theo IP; token **không bao giờ** vào log/audit (audit ghi share id).

## BD-67 — Chương trình phòng ngừa: duyệt nội dung (Phase 26)
- Danh mục thật **rỗng** cho đến khi bác sĩ/chủ lâm sàng duyệt. Chỉ `content_status='approved'` mới đăng ký được; `approved/retired` bắt buộc có `clinical_owner` + `approved_at` (CHECK). Nội dung đã duyệt **bất biến** (trigger `program_content_guard`): chỉ cho phép `approved→retired`. Bản nháp/fixture không xuất hiện khi `CATALOG_FIXTURE_MODE=false`.
- Đăng ký: **chỉ chính người đó** (`consentConfirmed:true` bắt buộc, ngược lại `CONSENT_REQUIRED`), một đăng ký `active` mỗi chương trình/người. Tiến độ = hành động đã làm / tổng hành động; người thân có scope `summary` chỉ đọc.

## BD-68 — Mục tiêu sức khỏe (Phase 26)
- Mục tiêu do người dùng tự đặt (không phải nội dung lâm sàng): tối đa 20 mục tiêu `active`, check-in lùi tối đa 31 ngày, không tương lai. Tiến độ tính theo ngày/tuần địa phương của chủ. Mục tiêu `achieved/archived` không nhận thêm check-in. Chỉ chủ ghi; người thân có scope `summary` chỉ đọc. `note` của check-in được kiểm tra nhưng **không lưu** (hợp đồng gốc không có trường).

## BD-69 — Yêu cầu dữ liệu của cơ sở do PUSO quản lý (Phase 26)
- Không tích hợp bệnh viện, không principal cơ sở, không đăng nhập vận hành ⇒ **không có endpoint HTTP** nhận yêu cầu từ cơ sở (sẽ cần mô hình danh tính vận hành mà sản phẩm chưa quyết). Đường duy nhất là `DataRequestsService.createByOperator` (công cụ nhân viên/seed): kiểm tra cơ sở nằm trong danh bạ hiển thị được, chủ thể là tài khoản `active`, scope hợp lệ; audit `actorType='system'`.
- Chỉ chính chủ thể liệt kê/trả lời (người lạ 404); duyệt cần consent `provider_sharing` (đã có từ Phase 21). `GET /me/provider-connections` liệt kê cơ sở đang được chia sẻ (grant còn hiệu lực + consent còn hiệu lực), không cho phép cơ sở đọc gì. Cơ sở **không có đường đọc dữ liệu** nào ở Phase 26.

## BD-70 — Trợ lý AI: cổng LlmGateway và trạng thái không khả dụng trung thực (Phase 27)
- Trợ lý chỉ phụ thuộc cổng `LlmGateway` (không function calling). Mặc định `LLM_PROVIDER=none` ⇒ `POST /ai/conversations` và tin nhắn trả **503 `AI_UNAVAILABLE`** sau khi kiểm quyền; không lưu gì, không bịa câu trả lời.
- Bộ điều hợp **xác định** (`test_deterministic`) chỉ để kiểm thử: văn bản cố định, mọi tin lưu `generator.kind=test_adapter`; **env từ chối bật ở staging/production**. Không bao giờ trình bày như suy luận AI. Không có nhà cung cấp thật nào được tích hợp hay kiểm chứng trong Phase 27 (cần L2/L3 + lựa chọn nhà cung cấp, [EXT]).
- Dữ liệu cá nhân chỉ rời tiến trình khi bộ điều hợp **không cục bộ** *và* `AI_EXTERNAL_TRANSMISSION_APPROVED=true` (mặc định false); chưa có bộ điều hợp ngoài nào.

## BD-71 — Ngữ cảnh tối thiểu, kiểm lại quyền và consent mỗi tin (Phase 27)
- Ngữ cảnh dựng **cho từng tin nhắn**, qua cùng đường `ReadsService.latest` (AccessPolicy scope `vitals`, có audit khi đọc dữ liệu người khác) + scope `insights` (tài nguyên `ai_assistant`) + consent `ai_analysis` **của subject**. Nội dung: giá trị mới nhất từng chỉ số kèm nguồn/chất lượng/độ cũ, danh sách chỉ số **thiếu dữ liệu**, không tên/SĐT/id/tệp/thuốc/lịch hẹn/người khác.
- Kiểm quyền+consent **trước** khi gọi mô hình và **lại sau** khi mô hình trả lời, trước khi lưu/hiển thị: rút consent hoặc thu hồi grant (kể cả giữa cuộc gọi) thắng. Lịch sử gửi mô hình tối đa 6 lượt gần nhất của chính hội thoại.
- Tin nhắn người dùng luôn là lượt `user` riêng, không nối vào system prompt hay ngữ cảnh; system prompt có phiên bản (`assistant-v1`).

## BD-72 — Guardrail đầu vào/đầu ra và giới hạn trung thực (Phase 27)
- **Khẩn cấp:** danh sách từ khóa **tạm thời, chưa được clinical owner duyệt** ([CẦN XÁC NHẬN] ở AI §5); chỉ leo thang (hướng dẫn gọi 115 + SOS) bằng **văn bản cố định**, không gọi mô hình, không dùng dữ liệu, hoạt động cả khi không có nhà cung cấp; `generator.kind=static_safety`.
- **Đầu ra:** deny-list (xác suất/% nguy cơ, chẩn đoán khẳng định, liều thuốc, tăng/giảm liều, khuyên ngừng thuốc) ⇒ thay bằng câu từ chối cố định, `safety.flag=refused`, bản gốc **không lưu**; SĐT/email/UUID bị che (`redacted`). Đây là **lớp phòng thủ nỗ lực tốt nhất, không phải bằng chứng an toàn y tế**; mô hình thật cần đánh giá riêng (Phase 28/30).
- Giới hạn 30 tin/giờ/người (`RATE_LIMITED`), 200 tin/hội thoại (`LIMIT_REACHED`), timeout `LLM_TIMEOUT_MS` (20 s) ⇒ `AI_UNAVAILABLE`. Audit ghi *đã trả lời* + cờ an toàn, **không** ghi nội dung.

## BD-73 — Lưu trữ hội thoại 90 ngày (Phase 27)
- `expires_at` ≤ 90 ngày (CHECK). Hết hạn ⇒ 404 ngay (kể cả khi job chưa chạy); job `purge-ai-conversations` **tắt mặc định** (`PURGE_AI_CONVERSATIONS_ENABLED=false` từ Phase 28, tới khi chính sách lưu giữ được duyệt — cùng nguyên tắc #8 ở trên; bật thì xóa thật cùng tin nhắn). Chủ xóa được bất cứ lúc nào (`DELETE`, xóa thật). Không dùng để huấn luyện. Rút consent **không** xóa lịch sử cũ (chỉ chặn tin mới) — chủ vẫn đọc/xóa được của mình.

## BD-74 — Insight: template có version, chỉ dùng ngưỡng đã duyệt (Phase 27)
- `insight_templates` (khởi đầu **rỗng**): `approved/retired` bắt buộc `clinical_owner`+`approved_at`, nội dung bất biến (trigger), chỉ `approved→retired`. Quy tắc = trung bình cửa sổ N ngày cao hơn **baseline cá nhân** (Phase 22) ít nhất `deltaThreshold` — tham số do clinical owner duyệt, **không có mặc định trong mã**.
- Không có template duyệt ⇒ `not_available`; thiếu ngày dữ liệu hoặc baseline ⇒ `insufficient_data`; chưa đạt ngưỡng ⇒ `not_available`; chưa consent ⇒ `consent_required`. Văn bản chỉ là template đã duyệt điền số của người đó; không mô hình viết, không chẩn đoán/xác suất. `generator={kind:template,version:code@n}`, `basedOn[]` nêu dữ liệu đã dùng. Fixture chỉ hiện khi `CATALOG_FIXTURE_MODE`.
- `GET /members/{id}/risk-assessment` **không** thuộc Phase 27 (Phase 28).

## BD-75 — Risk registry và kết quả chỉ từ model đã duyệt (Phase 28)
- `risk_model_versions` (khởi đầu **rỗng**, không seed): `(code, version)` duy nhất; `approved/suspended/retired` bắt buộc `clinical_owner`, `model_card_ref`, `min_data_completeness` (>0), `input_spec`, `approved_at` (CHECK). Trigger: chuyển trạng thái một chiều (development→clinical_validation→approved→suspended↔approved/retired; retired cuối), nội dung đã duyệt **bất biến** (muốn đổi = version mới), chỉ xóa được bản chưa từng qua development. `source` ∈ puso_entered | synthetic_fixture (fixture chỉ thấy khi `CATALOG_FIXTURE_MODE`, cấm ở staging/production). Role ứng dụng chỉ SELECT: duyệt model là quy trình lâm sàng ngoài API.
- `risk_assessments`: **append-only** (trigger chặn UPDATE/DELETE; role ứng dụng chỉ SELECT/INSERT); trigger `risk_assessment_guard` từ chối dòng nếu model không `approved`, hoặc `data_completeness` < `min_data_completeness` của model với kết quả `computed/withheld_low_confidence`. Không có xác suất số ở bất kỳ đâu. `input_spec` ({windowDays, features[]}) là bổ sung so với DATABASE_DESIGN gốc: không có nó thì không xác định được "đủ dữ liệu" mà không bịa ngưỡng.

## BD-76 — Trạng thái nguy cơ trung thực, mặc định `not_available` (Phase 28)
- Thứ tự: kiểm quyền (người lạ 404; thiếu `insights`/`vitals` 403; đọc của người khác ghi audit) → consent `ai_analysis` (thiếu/rút ⇒ `consent_required`, lịch sử rỗng) → có model approved? không ⇒ `not_available` → có engine? không ⇒ `not_available` → completeness theo **`min_data_completeness` của model** (làm tròn xuống; ngày thiếu không nội suy) dưới ngưỡng ⇒ `insufficient_data` + `missingData` (không gọi engine) → gọi engine → kết quả hợp lệ được lưu (idempotent theo subject+feature_hash+model) → `available`/`withheld_low_confidence`.
- Consent được kiểm lại **sau** khi engine trả lời, trước khi lưu/trả. Engine lỗi/timeout/sai hợp đồng ⇒ **503 `RISK_ENGINE_UNAVAILABLE`** (+ `Retry-After`), không lưu gì, không lộ chi tiết nội bộ; UI màn 07/07a hiển thị như "chưa khả dụng". Mô hình đột quỵ mức cao **không** tự gửi thông báo khẩn cấp (quy trình clinical owner chưa có).

## BD-77 — Hợp đồng FastAPI và cô lập dev (Phase 28)
- `docs/backend/risk-engine.openapi.yaml` (`POST /v1/assess`): chỉ đặc trưng có cấu trúc (trung bình theo ngày), không văn bản tự do, không id/tên/SĐT; service token; timeout 5 s; `Idempotency-Key` = hash đặc trưng. `RISK_ENGINE_PROVIDER` `none` (mặc định) | `fastapi`; URL phải ở mạng riêng trừ khi `AI_EXTERNAL_TRANSMISSION_APPROVED`; không theo redirect.
- Phản hồi **không được tin**: phải đúng schema (không trường thừa/không số), đúng model+version, `validation_status=approved`, và `environment` hợp lệ: `development` chỉ chấp nhận cho model `synthetic_fixture` ngoài staging/production; `staging` bị từ chối ở production. Khung `risk-engine/` luôn trả `withheld_low_confidence` với `validation_status=development` (backend không bao giờ chấp nhận là kết quả duyệt) và từ chối chạy ở production.

## BD-78 — Carry-over Phase 27 xử lý ở Phase 28
- `PURGE_AI_CONVERSATIONS_ENABLED` mặc định `false` (BD-73 sửa). Hết hạn vẫn đọc là 404; chủ xóa được bất cứ lúc nào.
- Disclaimer "không thay thế tư vấn y tế" của trợ lý do UI hiển thị; gắn từ API vào từng tin là việc của Phase 29 (rủi ro/insight đã trả `disclaimer` trong body).
- Giữ nguyên giới hạn: chưa kiểm chứng mô hình thật, từ khóa khẩn cấp tạm thời chưa duyệt, chưa có ngân sách token/giám sát lạm dụng. Timeout: nguyên nhân các lần chậm/treo của máy dev (Phase 25/27) **chưa được xác định** — không khẳng định nguyên nhân gốc.

## BD-79 — Frontend nối API: không bao giờ rơi về mock khi API lỗi (Phase 29)
- `VITE_API_MODE=http` dùng `httpServices` cho các nhóm đã nối; lỗi API là lỗi hiển thị (`ApiError`/`NetworkError`), không thay bằng dữ liệu mẫu. Nhóm chưa nối: build production ở chế độ http **không khởi động** trừ khi `VITE_ALLOW_MOCK_GROUPS=true` (bản review, có banner); phương thức `family` chưa nối ném `NotConnectedError`.
- Token truy cập chỉ ở bộ nhớ; refresh single-flight trong tab (promise dùng chung) và giữa tab (Web Locks `puso-refresh` + `BroadcastChannel('puso-auth')`); chỉ phát lại GET/PUT/DELETE hoặc POST có `Idempotency-Key`, còn lại báo `RETRY_REQUIRED`; `SESSION_REVOKED` ⇒ đăng xuất cục bộ ngay, xóa cache truy vấn/chat. API phải cùng origin (cookie `__Host-` + `APP_ORIGIN`): dev/preview dùng proxy `/api`.

## BD-80 — Rủi ro đã biết: tải lại trang giữa lúc refresh đang bay làm mất phiên (Phase 29; **giải quyết bằng BD-85 ở Phase 29.1**)
- Backend xoay refresh token ngay khi nhận; nếu trình duyệt hủy phản hồi (tải lại/đóng tab) thì cookie mới không được lưu và lần refresh sau dùng token cũ ⇒ bị coi là tái sử dụng ⇒ `SESSION_REVOKED` (người dùng phải đăng nhập lại). Phát hiện bằng E2E thật (`page.reload()` ngay sau `goto`). Test chờ `networkidle` trước khi tải lại; **không** nới lỏng phát hiện tái sử dụng. Hướng xử lý (cửa sổ ân hạn ngắn cho đúng token vừa xoay, cần review bảo mật) để Phase 30.

## BD-81 — Mô phỏng ≠ thật ở màn SOS/AI/nguy cơ (Phase 29)
- SOS thật: `simulated=false`, nội dung nói rõ PUSO không tự gọi cấp cứu, nhắc gọi 115, không địa chỉ mẫu; AI: `AI_UNAVAILABLE` hiện thông báo trung thực + 115; nguy cơ: chỉ hiển thị khi `status=available` (hiện **không bao giờ** xảy ra vì không có mô hình).

## BD-82 — BD-80: phương án client không đủ → sửa ở máy chủ bằng BD-85 (Phase 29.1)
- Client-only (`keepalive`, dấu in-flight) chỉ giảm nhẹ: 1 đạt/5 thất bại trên 6 lần. **Đã được phê duyệt** sửa ở máy chủ: xem BD-85 (`keepalive` vẫn giữ). Trạng thái: **đã giải quyết bằng BD-85**.

## BD-83 — Jest `testTimeout` theo project không có hiệu lực (Phase 29.1)
- **Nguyên nhân (đã xác nhận bằng spec thăm dò):** Jest chỉ đọc `testTimeout` ở cấu hình gốc; giá trị 30 s khai báo trong project `integration` bị bỏ qua → mặc định 5 s, nên `afterAll`/khởi động worker/chờ OTP chập chờn bị timeout (đều đạt khi chạy riêng).
- **Sửa:** `jest.setTimeout(30_000)` trong `test/integration/contract-setup.ts` — áp dụng đúng giá trị **đã khai báo từ trước**, không tăng toàn cục, không retry.

## BD-84 — Chặn còn lại có chủ đích sau 29.1
- **Care task / nudge (12d, mục ở 04/11):** backend không có endpoint (BD-11) → UI ẩn/EmptyState, không dữ liệu giả. **Đã đóng ở Phase 35 (BD-102)** bằng yêu cầu gửi tới chủ dữ liệu (không ghi thay; BD-11 vẫn mở).
- **Thanh toán/gói (24):** ngoài phạm vi backend.
- **`GET /resources/{kind}/{id}/owner`:** có trong OpenAPI nhưng **chưa triển khai**; `ScreenGate` nhận 404 → để trang tự tải tài nguyên, phân quyền do máy chủ cưỡng chế (không lộ dữ liệu). Cần triển khai nếu muốn chặn sớm ở UI.
- **Báo cáo gia đình** không chia sẻ bằng liên kết (API chỉ cho báo cáo cá nhân).
- **Chương trình phòng ngừa** rỗng tới khi có nội dung được duyệt lâm sàng; **danh mục cơ sở/bác sĩ** rỗng tới khi có nguồn đối tác thật.
- **Hoãn hợp lệ:** Phase 23 (thiết bị/wearable), LLM, mô hình nguy cơ, tích hợp bệnh viện, SMS/push, điều phối cấp cứu.

## BD-85 — Cửa sổ phục hồi refresh token (grace) — quyết định bảo mật (Phase 29.1)
- **Quy tắc:** token đã dùng được chấp nhận lại **chỉ như phục hồi** khi đồng thời: (1) trong `REFRESH_GRACE_SECONDS` (mặc định **3**, 0–10; **0 = tắt**, quay về phát hiện tái sử dụng nghiêm ngặt) kể từ lúc xoay; (2) phiên còn hiệu lực (chưa thu hồi/hết hạn/đăng xuất, người dùng `active`); (3) **token kế nhiệm chưa được dùng** (tức đây đúng là token liền trước); (4) kế nhiệm khớp băm. Ngoài các điều kiện này → `reuse_detected`, thu hồi cả phiên như cũ.
- **Trả đúng cùng một kế nhiệm:** kế nhiệm = `HMAC-SHA256(khóa HKDF từ OTP_PEPPER, băm token liền trước)` (tất định). Nhờ vậy phục hồi tính lại được cùng token mà **không lưu plaintext** (DB chỉ giữ SHA-256) và không ghi log. Không xoay thêm, không nhánh song song, **không gia hạn cửa sổ** (`usedAt` giữ nguyên). Chỉ biết token liền trước không đủ để tính kế nhiệm nếu không có khóa máy chủ.
- **Nguyên tử/đồng thời:** xoay vẫn là một giao dịch có cập nhật có điều kiện (`usedAt IS NULL`); request thua cuộc đua giờ đọc lại hàng đã commit và đi vào phục hồi thay vì bị coi là trộm. N request đồng thời với một token → N phản hồi 200 cùng một cookie kế nhiệm. Kiểm tra sống của phiên khi phục hồi bằng `updateMany(revokedAt IS NULL)`.
- **Ghi vết:** `auth.refresh_token.recovered` (audit, chỉ `elapsedMs`; không token).
- **Rủi ro còn lại (tường minh):** kẻ có token liền trước (đánh cắp) và phát lại **trong ≤3 s sau lần xoay hợp lệ, trước khi kế nhiệm được dùng** sẽ nhận cùng kế nhiệm + access token mới. Giảm thiểu: cửa sổ ngắn; đóng ngay khi kế nhiệm được dùng; sau đó mọi phát lại là tái sử dụng → thu hồi cả phiên; hai bên cùng giữ một kế nhiệm thì lần dùng thứ hai sau cửa sổ bị phát hiện. Token cũ hơn một bậc không bao giờ phục hồi. Khóa dẫn xuất lộ + token liền trước lộ cho phép tính kế nhiệm (cần chiếm cả khóa máy chủ).
- **Kiểm chứng:** `test/integration/auth-refresh-recovery.spec.ts` (9 test: phục hồi cùng kế nhiệm, đồng thời ×3, hết hạn cửa sổ, token cũ hơn, kế nhiệm đã dùng, đăng xuất/thu hồi/hết hạn phiên, cách ly phiên, không lưu plaintext); `auth.spec.ts` chạy với grace=0 để giữ nguyên các test nghiêm ngặt; E2E thật tải lại ở 40–340 ms: trước thất bại, sau **3/3 đạt**.

## BD-86 — Sinh liều không giới hạn 14 ngày, tăng dần, và quét toàn cục theo ứng viên (Phase 30)
- **Vấn đề đo được:** `generateAllDoses` quét toàn bộ thuốc đang dùng mỗi 10 phút: 1.199 thuốc / 53.648 liều → **≈ 8,3–9,5 s mỗi lượt** (≈ 7,9 ms/thuốc, tuyến tính theo số thuốc). Và worker ngừng > 14 ngày **làm mất** các lần uống chưa sinh (backfill tối đa 14 ngày) — test ngừng 33 ngày xác nhận 0 liều trong khoảng trống.
- **Quyết định:** bỏ trần `BACKFILL_DAYS`; sinh tăng dần từ liều đã sinh cuối cùng của từng lịch (`max(effective_from, last − 1 ngày)`; idempotent nhờ ràng buộc duy nhất sẵn có); job chỉ chọn thuốc còn thiếu liều trong chân trời (`max(scheduled_for) < now + (generateDays−1) ngày`) hoặc chưa có liều. Liều quá hạn do ngừng worker vẫn được sinh rồi `markMissedDoses` đóng thành `missed` (không giả là đã uống).
- **Kết quả:** quét toàn cục **≈ 125–134 ms** (≈ 0,1 ms/thuốc, ~70× nhanh hơn) trên cùng bộ dữ liệu; khoảng trống 33 ngày được phục hồi (≥ 17 liều trong cửa sổ). Test: `phase30-medjobs.spec.ts`.
- **Còn lại:** khi ngừng rất dài, số liều sinh ra tỉ lệ thuận với thời gian ngừng (một lần, không lặp lại); chưa có cảnh báo vận hành (Phase 31).

## BD-87 — Tách khóa dẫn xuất refresh khỏi `OTP_PEPPER` (Phase 30)
- Kế nhiệm refresh (BD-85) từng dẫn xuất bằng HKDF từ `OTP_PEPPER` — một bí mật dùng cho mục đích khác (niêm phong mã OTP/băm). Thêm `REFRESH_DERIVATION_KEY` (≥ 32 ký tự): **bắt buộc ở staging/production**, phải khác `OTP_PEPPER` và `LOG_HASH_PEPPER`; dev/test không đặt thì dùng lại `OTP_PEPPER` (giữ tương thích). Đổi khóa chỉ làm các phục hồi đang bay (≤ 3 s) thất bại → bị coi là reuse → đăng nhập lại; không mất dữ liệu.
- Kiểm chứng: `phase30.spec.ts` (xác định, tách khóa, từ chối trùng/ngắn). Phần "bắt buộc ở staging/production" chỉ kiểm bằng đọc mã (env staging/production chưa nạp được khi `SMS_PROVIDER` chỉ nhận `log`).

## BD-88 — Nguyên nhân lỗi OTP chập chờn: số điện thoại test trùng tài khoản có sẵn (Phase 30)
- **Nguyên nhân (đã xác định, không còn "chưa rõ"):** helper test rút số ngẫu nhiên trong 10⁸ số; DB test tích lũy tài khoản (≈ 25.000 số `+849…` tại thời điểm đo) nên mỗi lần đăng ký có xác suất ≈ 2,5×10⁻⁴ trúng một số đã có → máy chủ đúng thiết kế trả giả `account_exists` (chống dò tài khoản) và **không** có OTP → "no OTP sent". Với ~600 lượt đăng ký/lượt chạy: ≈ 14%/lượt và tăng theo kích thước DB. Không phải lỗi hàng đợi/worker (test chứng minh: đăng ký số trùng chỉ giao `account_exists`).
- **Sửa (không retry/không tăng timeout):** `uniquePhone()` (dải `+846…` — không có tài khoản cũ nào — theo đồng hồ centisecond + bộ đếm đơn điệu; không lặp trong ~11 ngày; yêu cầu chạy tuần tự `--runInBand`, hai tiến trình test đồng thời trên cùng DB có thể trùng) thay mọi bộ sinh ngẫu nhiên. Bản đầu (giây × 1000 trong dải `+849…`) vẫn trúng 1 tài khoản ngẫu nhiên cũ ở lượt gate thật — chính là bằng chứng xác nhận nguyên nhân; thông báo lỗi nay nêu các cuộc gọi nhà cung cấp cho số đó. Không đổi mã sản phẩm.
- **Giới hạn:** nguyên nhân suy ra từ số liệu xác suất + test hành vi; không bắt được lần lỗi gốc để xác nhận 1-1.

## BD-89 — Giới hạn tài nguyên của risk-engine (Phase 30)
- `features`: ≤ 32 khóa, ≤ 400 điểm/khóa, chuỗi có độ dài tối đa, `mean` không NaN/Inf; thân yêu cầu > 256 KiB → 413. Trước đó danh sách không giới hạn (chỉ có xác thực bearer, mạng nội bộ). Engine vẫn là khung (luôn `withheld_low_confidence`).

## BD-90 — Backfill liều giới hạn 90 ngày (sửa BD-86) (Phase 31)
- BD-86 bỏ trần 14 ngày nhưng để mở: một lịch bị bỏ rất lâu có thể sinh hàng chục nghìn hàng trong một giao dịch. Nay `MAX_BACKFILL_DAYS = 90`: liều cũ hơn 90 ngày so với `now` **không** được tạo bù (khoảng trống đó để trống, không bịa là "đã uống"); trong 90 ngày vẫn được bù và `markMissed` đóng thành `missed`.
- Đo: lịch 5 lần/ngày, hiệu lực từ 400 ngày trước, không có liều → **490 hàng**, cũ nhất 90 ngày, 185 ms, lần chạy thứ hai tạo 0 (idempotent), sau `markMissed` không còn liều `scheduled` quá hạn (`phase30-medjobs.spec.ts`). Đánh đổi (mất liều > 90 ngày) cần chủ sản phẩm chấp nhận; đổi hằng số nếu cần.

## BD-91 — Hạn mức dung lượng tệp theo chủ dữ liệu (Phase 31)
- `FILE_USER_QUOTA_BYTES` (mặc định 1 GiB, 15 MiB–100 GiB): tổng `size_bytes` của tệp chưa xóa, không tính `infected`/`failed`; vượt ⇒ `409 LIMIT_REACHED` khi khởi tạo upload (kiểm trong cùng giao dịch với giới hạn "20 upload chưa xong/giờ"). Con số 1 GiB là **mặc định kỹ thuật chống lạm dụng, chưa phải quyết định sản phẩm**. Chưa có quota theo gói hay quota theo người thân; tệp đã xóa mềm không tính.
- Kiểm: `phase31.spec.ts` (đúng ngưỡng cho phép, vượt bị 409, người dùng khác không ảnh hưởng); `openapi.yaml` ghi 409.

## BD-92 — Cảnh báo vận hành nằm trong worker; chưa có kênh gọi người (Phase 31)
- `evaluateOpsAlerts` (hàm thuần) + `collectOpsStatus` đánh giá: tuổi/thất bại hàng đợi (SOS ngưỡng 30 s, critical), outbox kẹt, scanner không trả lời PING (critical, fail closed), tuổi CSDL chữ ký ClamAV (`zVERSION`, > 3 ngày = warning), kho đối tượng không với tới (critical), tệp chờ quét > 15 phút. Worker ghi `ops alert` (warn) mỗi phút và phục vụ `/internal/ops-status` (loopback). Mỗi probe có timeout 3 s; lỗi/timeout = "down" (không treo). Không đọc dữ liệu cá nhân hay lâm sàng.
- **Không có** pager/dashboard (chưa chọn nhà cung cấp, không dịch vụ trả phí): tiêu chí "cảnh báo tới người trực" chưa đạt. Ngưỡng là điểm khởi đầu, không phải SLA.

## BD-93 — Công cụ sao lưu/khôi phục cục bộ và cô lập DB kiểm thử (Phase 31)
- `ops:backup`/`ops:verify`/`ops:restore`: pg_dump + tar volume MinIO + manifest SHA-256; verify khôi phục vào DB và MinIO **tạm**, so số hàng và băm từng tệp; restore chỉ vào DB mới. Bản sao đối tượng là sao chép tệp (crash-consistent; nhất quán khi dừng api/worker). Phát hiện kèm: hàng `clean` mà object vắng trong kho được liệt kê (lệch DB↔bucket).
- `test:int:fresh` + dọn DB mồ côi trong `global-setup`: giảm trôi dữ liệu giữa các lượt chạy; `test:int` thường vẫn dùng DB tích lũy (cố ý, cho các phép đo). Hai lượt `test:int` đồng thời là sai quy trình.
- Không thay thế PITR; chưa mã hóa/ngoài máy.

## BD-94 — Không xóa tự động mới; công tắc xóa bị chặn ở staging/production (Phase 31)
- Không thêm job xóa dữ liệu. `RETENTION_POLICY.md` liệt kê xóa kỹ thuật đang chạy và 3 xóa không thể hoàn tác đang TẮT; `ops:validate-env` từ chối bật chúng ở staging/production; test đơn vị khóa danh sách bảng bị xóa và cấm `DELETE FROM` lên dữ liệu lâm sàng/đồng thuận/audit.

## BD-95…BD-99 — Lifestyle Medicine (Phase 32+) — **ĐÃ DUYỆT (chủ dự án) để bắt đầu Phase 32; BD-95/96 áp dụng ở Phase 32, BD-97–99 áp dụng ở phase tương ứng** (xem `LIFESTYLE_MEDICINE_PLAN.md`, `PHASE_32_REPORT.md`)
- **BD-95 Phạm vi quyền:** thêm scope `lifestyle` (dinh dưỡng, vận động, giấc ngủ) ở Phase 32 và `lifestyle_sensitive` (căng thẳng, chất có hại, xã hội) ở Phase 34; không preset nào chứa chúng; grant cũ không tự mở rộng; `lifestyle_sensitive` mặc định loại khỏi ngữ cảnh AI, báo cáo gia đình, thẻ khẩn cấp, yêu cầu dữ liệu cơ sở, nội dung thông báo. *Phương án thay thế:* dùng lại `summary`/`vitals` (không khuyến nghị: lộ dữ liệu nhạy cảm theo scope rộng).
- **BD-96 Chỉ tự khai, một nguồn sự thật:** `source` ∈ {`self_report`}; `device` bị DB từ chối tới khi Phase 23 mở. Số đo định lượng vào `health_measurements` (manual), thẻ/nhật ký vào `lifestyle_entries`, cùng giao dịch, không ghi đôi. Không dùng `stress_index` cho tự đánh giá. Người thân không ghi thay (BD-11/BD-46).
- **BD-97 Care-task/nudge không phải ghi thay:** là yêu cầu gửi tới chủ dữ liệu, chỉ chủ hoàn thành/từ chối bằng lựa chọn cố định; nudge 3/ngày/cặp; chỉ trong ứng dụng. Quyết định ghi thay thật (BD-11) vẫn riêng và mở.
- **BD-98 Không công thức lâm sàng:** không điểm mẫu hình ăn uống, không quy đổi đơn vị cồn, không ngưỡng/nhãn đánh giá, không so với dân số; chỉ đếm/tổng/trung bình. Thêm chúng cần clinical owner duyệt công thức bằng văn bản.
- **BD-99 Nội dung cần duyệt:** từ ngữ thang căng thẳng 1 chạm, danh mục món/tác nhân, câu hỏi xã hội/cô đơn (`lifestyle_instruments`, bản quyền công cụ khảo sát nếu có), lựa chọn đáp check-in: `content_status` mặc định `draft`; tới khi duyệt, tính năng hiển thị "chưa khả dụng". Lưu giữ/xóa theo `RETENTION_POLICY.md` (không xóa tự động mới).

### BD-100 — Dinh dưỡng tự khai (Phase 33; áp dụng BD-96/BD-98) — ĐÃ TRIỂN KHAI CỤC BỘ
- **Chỉ nhãn và số đếm người dùng tự nhập:** loại bữa (`breakfast|lunch|dinner|snack`), nhóm thực phẩm (9 nhãn cố định, nhiều lựa chọn), mô tả ≤200 ký tự, khẩu phần *tương đối so với thường lệ* (`small|medium|large`; không gam/kcal/natri). Không nhận diện ảnh, không ước tính calo, không giá trị dinh dưỡng, không khuyến nghị ăn uống, không điểm/ngưỡng.
- **Hai loại ghi nhận** trong `lifestyle_entries` (không bảng mới, không đo lường mới): `kind='meal'` (có `occurredAt`) và `kind='diet_habit'` (một ngày: số lần ăn rau / trái cây / đồ uống có đường / món mặn-chế biến sẵn, 0–20). Nhãn là danh mục cố định, **từ ngữ/nhãn cuối cùng cần clinical owner duyệt (BD-99)**. DB ràng buộc cặp pillar/kind.
- **Thiếu ≠ 0:** trường không khai = `null`/vắng mặt; `0` chỉ khi người dùng nhập 0. Tóm tắt chỉ đếm/tổng; mục chưa từng khai **vắng mặt** trong `habits`; `daysNone` đếm ngày khai 0 tường minh. Thói quen cùng ngày: giá trị mới nhất của từng mục thắng.
- **Cửa sổ thời gian:** bữa ăn không ở tương lai (+5 phút) và không quá 90 ngày; ngày thói quen cùng giới hạn (lỗi `VALIDATION_FAILED`, `TIMESTAMP_IN_FUTURE`/`TIMESTAMP_TOO_OLD`).
- **Sửa/xóa:** `PATCH` sửa mọi trường mô tả của bữa ăn/thói quen (`null` xóa trường tùy chọn; bữa phải còn nhóm hoặc mô tả; thói quen phải còn ≥1 mục); trường của loại khác ⇒ 422. Xóa mềm. Chỉ chính chủ; quyền/consent/audit như BD-95/96 (audit không chứa mô tả).
- **Ảnh bữa ăn: không làm** (không thuộc phạm vi đã duyệt; sẽ cần quét file + quyền riêng + từ ngữ). Hạ tầng upload bảo mật giữ nguyên, không dùng ở Phase 33.
- **Giới hạn 20 lần ghi/trụ cột/ngày đã rà soát và giữ nguyên:** 6 bữa + thói quen ≪ 20; vẫn là chống lạm dụng, không phải ngưỡng lâm sàng. Không đổi âm thầm.
- **Mục tiêu và nhắc nhở ăn uống: Phase 36.**

### BD-101 — Căng thẳng & chất có hại tự khai (Phase 34; áp dụng BD-95/96/98/99) — ĐÃ TRIỂN KHAI CỤC BỘ
- **Scope `lifestyle_sensitive`** (12 scope): mở `stress` và `substances`; **không preset nào chứa** (`full` = 10 scope cũ); `lifestyle` **không** mở các trụ cột này và ngược lại. Tài nguyên `lifestyle_sensitive_entry` (`granteeWrite=false`). Chỉ chính chủ ghi/sửa/xóa (người thân có scope nhạy cảm vẫn 403). Đọc của người khác ghi audit `data.lifestyle_sensitive_entry.read` (scope `lifestyle_sensitive`), payload audit/log không chứa giá trị (log redact thêm `stressLevel|mood|triggers|substance|substanceCount`). Mặc định không vào ngữ cảnh AI, báo cáo gia đình, thẻ khẩn cấp, yêu cầu dữ liệu cơ sở, thông báo (không có đường nào đưa các trường này ra ngoài; có test).
- **Chống lộ gián tiếp:** người xem chỉ có `lifestyle`: `overview` hiển thị hai trụ cột này **giống hệt trụ cột chưa phát hành** (`not_available`, không đếm/ngày/nguồn) dù chủ có dữ liệu hay không; danh sách không lọc pillar loại chúng; `summary`/danh sách theo pillar ⇒ 403. Người xem chỉ có `lifestyle_sensitive` đọc theo pillar (overview/danh sách chung vẫn cần `lifestyle`).
- **Consent:** dùng chung `lifestyle_self_report` (v0 nháp). Không thêm purpose mới.
- **Căng thẳng & tâm trạng** (`stress_checkin`): `stressLevel`, `mood` thang số nguyên 1–5 do người dùng chọn (không nhãn chẩn đoán; giao diện chỉ ghi "1 = thấp nhất, 5 = cao nhất"), `triggers` (8 nhãn cố định), ghi chú. **Thư giãn** (`relaxation`): 7 loại cố định + số phút 1–240. **Chất có hại** (`substance_log`, một chất/ngày/bản ghi): `tobacco|vaping|alcohol|passive_smoke` + `substanceCount` 0–99 do người dùng tự nhập, **không quy đổi đơn vị** (BD-98). Nhãn/thang/từ ngữ cuối cùng cần clinical owner duyệt (BD-99); không có văn bản lâm sàng, khuyến nghị hay cảnh báo nào.
- **Thiếu ≠ 0:** mục không khai = `null`/vắng; `0` chỉ khi người dùng nhập 0. Tóm tắt chỉ đếm/tổng/trung bình 1 chữ số thập phân (stress: số lần khai, trung bình mức & tâm trạng, đếm tác nhân, số buổi/phút thư giãn; substances: theo từng chất `daysReported/total/daysNone`, cộng trong ngày; chất chưa từng khai **vắng mặt**). Không điểm, không phân loại, không so sánh, không "ngày bỏ".
- **Sửa/xóa:** như BD-100 (null xóa trường tùy chọn; check-in phải còn ≥1 mục; ngày của bản ghi chất không đổi — xóa và ghi lại). Giới hạn 20 bản ghi/trụ cột/ngày giữ nguyên (đã rà soát).
- **Không làm ở Phase 34 (cố ý):** check-in tuần L4 và `lifestyle_instruments` (cần từ ngữ đã duyệt, BD-99 — giữ "chưa khả dụng"), "ngày bỏ" thuốc, mục tiêu/nhắc nhở (Phase 36), kết nối xã hội (Phase 35), giao diện người thân (Phase 37).

### BD-102 — Kết nối xã hội, việc nhờ người thân và lời nhắc (Phase 35; áp dụng BD-95/97/98/99) — ĐÃ TRIỂN KHAI CỤC BỘ
- **Kết nối xã hội** là trụ cột `social` trong `lifestyle_entries` (`kind='social_contact'`, không bảng mới), thuộc scope `lifestyle_sensitive` (như BD-101: `lifestyle` không mở; overview của người chỉ có `lifestyle` thấy `not_available` giống hệt trụ cột chưa phát hành). Người dùng **tự chọn** nhãn: hình thức (7), với ai (6, tùy chọn), số phút (1–600, tùy chọn), cảm nhận được hỗ trợ (thang 1–5 người dùng chọn, tùy chọn; từ ngữ **nháp**, BD-99), ghi chú. **Không** đọc tin nhắn/danh bạ/vị trí/mức dùng điện thoại, **không** "không liên lạc" suy từ việc vắng mặt, **không** điểm cô đơn (schema `strict` từ chối mọi trường lạ). Tóm tắt chỉ đếm/tổng/trung bình 1 chữ số; thiếu ≠ 0; sửa/xóa như BD-101; giới hạn 20/trụ cột/ngày giữ nguyên.
- **Quyền *gửi yêu cầu* tách khỏi quyền đọc:** scope mới `care_requests` (13 scope), tài nguyên `care_request` (`granteeWrite=false`), **không preset nào chứa** (`full` = 10 scope cũ), không scope đọc nào ngầm có. Nó cho phép **hỏi** chủ dữ liệu — không phải ghi thay (BD-11 vẫn mở; BD-46 giữ nguyên). Người nhờ cần: quan hệ active + grant `care_requests` **hiện hành** do chủ cấp + đồng thuận **hiện hành** của chủ `lifestyle_family_checkin` (purpose mới, v0 nháp). Thiếu grant hoặc thiếu đồng thuận ⇒ **cùng một** 403 `PERMISSION_DENIED scope=care_requests` (người gửi không biết chủ đã đổi cái nào); người lạ ⇒ 404. Điều kiện được kiểm lại ở **mỗi** lần gọi và mỗi lần đọc nên thu hồi/rút đồng thuận có hiệu lực ngay.
- **`care_tasks`:** yêu cầu từ người nhờ tới chủ, `kind` cố định (`measure_bp|measure_glucose|take_meds|call_back|check_in`), `dueAt` tùy chọn (≤30 ngày tới), **không** văn bản tự do. Trạng thái `open → done|declined` (chỉ **chủ** trả lời, qua `PATCH`) hoặc `cancelled` (chỉ **người nhờ**, qua `DELETE`, không xóa vật lý). Trả lời không ghi gì về sức khỏe/cảm xúc (không tạo số đo, không `dose_event`). Chống lạm dụng: 1 yêu cầu `open` cho mỗi (người nhờ, chủ, loại) (409), ≤5 đang chờ, ≤10 yêu cầu/ngày/cặp (429); idempotency theo `Idempotency-Key`. Người khác chạm vào id ⇒ 404 (id không chọn chủ).
- **Lời nhắc (`care_nudges`):** `POST /members/{id}/nudges`, `kind` cố định, **≤3/ngày/cặp người gửi→người nhận** (429), chỉ **trong ứng dụng** (mẫu `care.nudge`): không SMS/push, không tuyên bố đã gửi qua kênh ngoài (hàng giao nhận chỉ `in_app`). Người nhận tắt hộp thư vẫn trả 202 như thường (người gửi không biết); cùng khóa idempotency không gửi hai lần.
- **Thông báo:** mẫu `care.task_requested`, `care.nudge` (cho chủ), `care.task_answered` (cho người nhờ), category `family`; `params` chỉ `{kind}` (+`status`), tên người gửi/chủ dựng khi đọc, **không** giá trị, ghi chú hay nội dung lối sống nhạy cảm. Thông báo đến chủ chỉ hiện khi người gửi **còn** được phép hỏi (kiểm lại mỗi lần đọc); thông báo trả lời đến người nhờ theo quy tắc scope thông thường (`care_requests`). Audit `care.task.created|answered|cancelled`, `care.nudge.sent` chỉ có `details={kind[,status]}`.
- **Giao diện:** không thêm màn: 12d (Việc chăm sóc) dùng API thật (nhờ / trả lời / rút lại / bật nhận yêu cầu), 11 (Gia đình) có nút "Nhắc" khi được cấp `care_requests`, 12c/21a hiện scope mới (mô tả riêng, ngoài "Toàn bộ"), thông báo 22 dùng mẫu mới. Không L5 riêng (12d là đích). Mock không bịa yêu cầu của người thân.
- **Không làm (cố ý):** ghi thay người thân (BD-11), SMS/push, văn bản tự do trong yêu cầu, "nhắc lặp lại/lịch" (Phase 36), mục tiêu, báo cáo lối sống (37), check-in tuần L4 / `lifestyle_instruments` (chờ từ ngữ duyệt, BD-99).

### BD-103 — Mục tiêu và nhắc nhở lối sống (Phase 36; áp dụng BD-95/96/98/99) — ĐÃ TRIỂN KHAI CỤC BỘ
- **Bảng riêng `lifestyle_goals`, không dùng `health_goals` (BD-68):** mục tiêu lối sống thuộc scope theo trụ cột (`lifestyle` / `lifestyle_sensitive`), còn `health_goals` thuộc `summary` và đi vào báo cáo/tuần; trộn một bảng sẽ làm lộ mục tiêu nhạy cảm qua API/báo cáo cũ. Hai API độc lập, không trùng chức năng (`health_goals` = tự check-in tay; `lifestyle_goals` = **tiến độ suy ra từ ghi nhận**).
- **Người dùng tự đặt, không đề xuất:** `pillar` + `measure` (danh mục đóng, 18 đại lượng: đếm/tổng/trung bình của ghi nhận tự khai — bước, phút vận động, số lần tập, số đêm/giờ ngủ TB, số bữa/lần ăn rau/trái cây/đồ uống có đường, số lần ghi căng thẳng/thư giãn, số thuốc lá/vape/rượu bia/khói thuốc người dùng nhập, số lần/phút liên lạc) + `target` + `period` (`day` | `week` thứ Hai–Chủ nhật, theo múi giờ hiện tại) + `dueDate` tùy chọn. `direction='at_most'` chỉ cho đại lượng "giới hạn" (đồ uống có đường, 4 chất) — một giới hạn **do người dùng chọn**, không phải ngưỡng lâm sàng (BD-98). Không tiêu đề/văn bản tự do (không có gì nhạy cảm trong dòng dữ liệu), strict schema, DB CHECK cặp (pillar, measure). Không mục tiêu y khoa tự gán, không con số mặc định.
- **Tiến độ không lưu, tính khi đọc** từ cùng `summarize()` với màn tổng hợp ⇒ sửa/xóa ghi nhận đổi tiến độ ngay, không có nguồn sự thật thứ hai, **không tạo số đo** (không `health_measurements` mới). `value=null` ⇒ `state='no_data'` (**chưa ghi ≠ 0 ≠ chưa đạt**; số đếm không có gì phía sau cũng là `null`; số 0 chỉ khi người dùng nhập 0). Trạng thái: `in_progress|met` (at_least), `within_limit|over_limit` (at_most — chỉ so với số của chính họ), `not_tracked` (đã đạt/lưu trữ). Không có trạng thái "thất bại/chưa đạt", không điểm, không nhãn tốt/xấu.
- **Vòng đời như BD-68:** `active → achieved` (**do người dùng đánh dấu**, không bao giờ suy ra) `→ active`; `archived` là cuối (409); không xóa (không DELETE route); tối đa 20 mục tiêu đang theo dõi (`LIMIT_REACHED`); trùng (measure, period, direction) đang theo dõi ⇒ 409 (khóa advisory). Tạo cần consent `lifestyle_self_report` hiện hành; chỉ chủ ghi; viewer có scope chỉ đọc; `GET …/goals` không có `pillar` thì mục tiêu nhạy cảm **vắng mặt** nếu chỉ có `lifestyle` (có `pillar` thiếu scope ⇒ 403); người lạ 404; đọc nhạy cảm ghi audit `data.lifestyle_sensitive_entry.read`. Audit `lifestyle.goal.created|updated` chỉ có `{pillar[,status]}`.
- **Nhắc nhở `lifestyle_reminders`:** của **chính mình** (route không có memberId ⇒ không ai xem/sửa của người khác; id lạ = 404), **không scope truy cập mới**. `pillar` + `localTime HH:MM` + `weekdays` (ISO 1–7) + `enabled`; tối đa 12; trùng (pillar, giờ) ⇒ 409; cần consent hiện hành khi tạo/bật. Chỉ trong ứng dụng (mẫu `lifestyle.reminder`, category `program` ⇒ **tắt được** hộp thư), **không SMS/push** và không nói đã ghi/chưa ghi. Trụ cột **nhạy cảm không bị gọi tên** (params `{}`, link `/lifestyle`, audit không nêu trụ cột).
- **Worker (`send-lifestyle-reminders`, mỗi 60 s):** một giao dịch/hàng gồm tạo thông báo **và** dời `next_due_at`, `FOR UPDATE SKIP LOCKED` + `source_key` = nhắc + ngày địa phương + `dedup_key` ⇒ chạy lại/hai worker không gửi đôi. Kiểm lại mỗi lần phát: user `active`, consent hiện hành (rút consent ⇒ không gửi, lịch vẫn tiến), hộp thư bật. **Bỏ lỡ:** trễ > 3 giờ (worker tắt/khởi động lại) ⇒ **bỏ qua, không gửi muộn**, nhảy tới lần tương lai kế tiếp (một lần, không dồn). **Múi giờ:** dùng múi giờ **hiện tại** của người dùng (đổi múi giờ ⇒ lịch dời theo, không phát theo giờ cũ); DST: giờ không tồn tại phát sau khoảng nhảy, giờ lặp chỉ lần đầu (`zonedInstant`). Sửa lịch/tắt/bật tính lại `next_due_at`; xóa là xóa thật.
- **Nội dung chương trình (BD-67) không đổi:** danh mục thật vẫn rỗng đến khi clinical owner duyệt; Phase 36 không thêm/duyệt nội dung; mọi thứ chưa duyệt vẫn "chưa khả dụng".
- **Không làm (cố ý):** gợi ý mức mục tiêu, mục tiêu y khoa tự gán, điểm/dự đoán, SMS/push, nhắc theo vị trí/hoạt động, chia sẻ mục tiêu/báo cáo lối sống cho người thân ở dạng tổng hợp (Phase 37), check-in tuần L4 / `lifestyle_instruments`, Phase 23.

### BD-104 — Báo cáo lối sống và chia sẻ cho người thân (Phase 37; áp dụng BD-66/95/96/102/103) — ĐÃ TRIỂN KHAI CỤC BỘ
- **Dùng lại hạ tầng báo cáo BD-66, không bảng/endpoint mới:** thêm hai mã mục vào `health_reports`/`ReportBuilder`: `lifestyle` (dinh dưỡng, vận động, giấc ngủ — tài nguyên `lifestyle_entry`, scope `lifestyle`) và `lifestyle_sensitive` (căng thẳng, chất có hại, xã hội — `lifestyle_sensitive_entry`, scope `lifestyle_sensitive`). Hai nhóm tách hẳn nên `lifestyle` không bao giờ mở trụ cột riêng tư và một báo cáo không có số đếm gộp 6 trụ cột. **Chỉ có khi được yêu cầu** (`sections=` / `memberIds=` / `days=` cho báo cáo trực tiếp; `sections` ở `POST /reports`); mặc định vẫn là 5 mục cũ nên không thay đổi báo cáo hiện có.
- **Số liệu = cùng `summarize()` của màn hình và mục tiêu (BD-103)** trên kỳ [from, to] theo múi giờ của chủ dữ liệu, ngày đầu/cuối tính trọn: đếm, tổng, trung bình thuần. `status='no_data'` (không có `figures`) ≠ 0; số 0 chỉ khi người dùng nhập 0. Mỗi trụ cột có `daysWithData`/`daysInPeriod` và `sources` (`self_report`; `device` chỉ khi Phase 23 có), mục có `source:'self_report'`. Không điểm, ngưỡng, so sánh, khuyến nghị, AI, thiết bị.
- **Mục tiêu trong báo cáo:** các mục tiêu chưa lưu trữ của đúng nhóm trụ cột đó; `progress` là số **tính** cho kỳ hiện tại (như BD-103); `confirmedByUser=true` **chỉ khi** người dùng tự đánh dấu `achieved`. Tính toán "đã bằng/vượt mức" không bao giờ thành "đã đạt".
- **Quyền kiểm lại mỗi lần đọc:** báo cáo trực tiếp và mọi lần đọc snapshot đều qua `AccessPolicy` từng (thành viên, mục) — nhóm không còn được phép bị gỡ và ghi vào `excluded`; thu hồi scope có hiệu lực ngay cả với snapshot đã tạo (`refilter`). Đọc nhóm riêng tư qua báo cáo vẫn ghi audit `data.lifestyle_sensitive_entry.read`. Người lạ không thể gọi tên thành viên (422 như BD-66) và không đọc được snapshot của người khác (404).
- **Liên kết chia sẻ (chỉ báo cáo cá nhân, BD-66):** người cầm liên kết ẩn danh ⇒ **không bao giờ** thấy `lifestyle_sensitive`; nhóm `lifestyle` chỉ hiện khi chủ **còn** đồng ý `lifestyle_self_report` (kiểm ở mỗi lần xem; rút đồng ý ⇒ liên kết trống, đồng ý lại ⇒ hiện lại); các nhóm bị ẩn **không** được liệt kê trong `excluded` (không hé lộ có tồn tại). Tạo liên kết cho snapshot có `lifestyle` cần đồng ý hiện hành (403 `CONSENT_REQUIRED`). Báo cáo gia đình không chia sẻ được (chứa dữ liệu người khác).
- **Rò rỉ qua metadata:** audit tạo/chia sẻ/xem chỉ có số lượng (kind, số mục), không có trụ cột/giá trị/token; không có thông báo nào về báo cáo; `excluded` chỉ nêu scope người xem đã tự yêu cầu.
- **Giao diện:** L7 `/lifestyle/report` (kỳ 7/14/30 ngày, `?member=` cho người thân, tạo liên kết 7 ngày — chỉ trụ cột không riêng tư), dashboard L1 thêm số đếm mục tiêu (đã đạt tách riêng) và dòng thuốc (hiển thị lại số liệu có sẵn, "chưa có liều" ≠ 0%), hồ sơ người thân có lối vào báo cáo khi có scope `lifestyle`/`lifestyle_sensitive`. Việc nhờ người thân (BD-102, `/family/tasks`) giữ nguyên.
- **Không làm (cố ý):** xuất PDF/CSV, báo cáo lối sống gộp vào báo cáo gia đình mặc định, chia sẻ liên kết cho người thân/nhà cung cấp, điểm tuần, tóm tắt tự sinh bằng AI, check-in tuần L4 / `lifestyle_instruments`, Phase 23.

### Áp dụng ở Phase 32 (BD-95/BD-96) — sai khác so với kế hoạch
- Scope `lifestyle` đã thêm (11 scope); **không preset nào chứa nó** (`full` = 10 scope cũ). `lifestyle_sensitive` **chưa** thêm (Phase 34). Grant cũ không đổi.
- Consent purpose `lifestyle_self_report` (v0 nháp); ghi cần consent của chính chủ (`CONSENT_REQUIRED`); đọc bởi người thân dùng `family_sharing` + scope như mọi dữ liệu khác.
- `PATCH /lifestyle/entries/{id}` **chỉ sửa trường mô tả** (loại tập, số lần thức giấc, ghi chú); sửa số lượng = xóa rồi ghi lại — để giữ một nguồn sự thật (số đo không bị sửa ngầm). Xóa là xóa mềm, kéo theo xóa số đo đi kèm trong cùng giao dịch.
- Màn bổ sung L1–L3 nằm ở `EXTRA_SCREENS`, **không** nằm trong registry 75 màn Stitch. Dashboard ở Phase 32 chỉ cho hồ sơ của chính mình (API đã hỗ trợ đọc theo thành viên; giao diện người thân ở Phase 37).
- Người thân có scope `lifestyle` nhận 403 khi ghi/xóa/sửa (khớp cách xử lý số đo), người không liên quan nhận 404.

### BD-105 — Kết luận kiểm Phase 38 (không thay đổi hành vi ngoài các sửa đã nêu)
- **`Retry-After` của trần chăm sóc = số giây thật tới 00:00 Asia/Ho_Chi_Minh kế tiếp** (trước đó xấp xỉ).
- **Log che thêm trường lối sống** (`REDACT_PATHS`): mọi số/văn bản tự khai của sáu trụ cột nằm trong danh sách.
- **403 cho người có quan hệ không scope được giữ** (BD-10) dù cho phép dò id UUID; ghi nhận là giới hạn, quyết định thay đổi thuộc sản phẩm.
- **Không bật xóa dữ liệu không hồi phục**; chính sách lưu giữ cho dữ liệu lối sống vẫn mở (BD-33).
- Test dùng đồng hồ ghim chỉ cho `Date` (`pinDate`), không bao giờ ghim timer thật; trần theo ngày của việc nhờ không ghim vì so với `now()` của DB.
