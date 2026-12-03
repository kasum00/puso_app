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
| BD-16 | `openapi.yaml` hiện sinh từ bảng thiết kế; từ Phase 18 sinh từ code | Đề xuất |
| BD-17 | Không cache quyết định phân quyền ở MVP | Đề xuất |
| BD-18 | API trả ISO 8601 + mã `snake_case`; định dạng hiển thị ở adapter frontend | Đề xuất |
| BD-19 | Chỉ chủ dữ liệu cấp/thu hồi quyền và trả lời yêu cầu dữ liệu | Đề xuất (đổi hành vi demo) |
| BD-20 | Backend đặt trong `backend/` của repo hiện tại | Đã áp dụng (Phase 18) |
| BD-21 | Giữ Prisma 6 ở Phase 18; đánh giá nâng Prisma 7 trước Phase 22 | **Mở** |
| BD-22 | Hàm `ensure_monthly_partitions` chạy SECURITY DEFINER để worker (không có DDL) tạo partition | Đã áp dụng (Phase 18) |
| BD-23 | JWT EdDSA tự cài trên `node:crypto`; khóa qua biến môi trường dạng JWK set, chưa mở endpoint JWKS công khai | Đã áp dụng (Phase 19) |
| BD-24 | Chống dò tài khoản: luôn 202 cùng hình dạng; challenge mồi; kết quả gửi SMS chỉ ghi ở DB, không trả về client | Đã áp dụng (Phase 19) |
| BD-25 | `audit_logs` + `AuditService` đưa lên Phase 19 (cần cho sự kiện auth) | Đã áp dụng (Phase 19) |
| BD-26 | Chưa có nhà cung cấp SMS → staging/production **từ chối khởi động** (thay vì danh sách số thử nghiệm) | Đã áp dụng (Phase 19), xem lại khi chọn nhà cung cấp |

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
- Phase 16–17: `openapi.yaml` và API_DESIGN §5–6 sinh từ một bảng endpoint (đã validate OpenAPI 3.1). Từ Phase 18: sinh từ code (zod → OpenAPI), CI so sánh với tài liệu; khác biệt phải được giải thích trong PR.

### BD-17 Không cache phân quyền
- Thu hồi quyền phải có hiệu lực ở request kế tiếp. Truy vấn grant có index `(subject, grantee) WHERE revoked_at IS NULL`; đo ở Phase 22/30 trước khi tính cache (nếu cache: TTL ≤ 30 s + xóa theo sự kiện).

### BD-18 Định dạng dữ liệu API
- ISO 8601, mã enum `snake_case` khớp CHECK của DB; nhãn hiển thị tiếng Việt và định dạng thời gian do adapter frontend tạo (FRONTEND_API_MAPPING §1). Server không trả chuỗi UI.

### BD-19 Chỉ chủ dữ liệu quản lý quyền
- Người xem chỉ được *xin* quyền. Đổi hành vi demo ở 12c, 21a, 70 (FRONTEND_API_MAPPING §3 C1–C2). Cần UX duyệt cách hiển thị (giữ bố cục đã duyệt, đổi trạng thái điều khiển).

### BD-20 Vị trí mã backend
- Thư mục `backend/` trong repo hiện tại (cùng CI, cùng tài liệu, chia sẻ schema zod sau này qua `packages/shared` nếu cần). Không di chuyển mã frontend.

### BD-21 Prisma 6 và cảnh báo `npm audit` — **MỞ**
- `npm audit --omit=dev` báo 4 lỗ hổng mức cao trong phụ thuộc cấu hình của Prisma 6 CLI (`effect` ReDoS, `deepmerge-ts`), chỉ được vá ở Prisma 7 (major, đổi cấu hình `prisma.config.ts` và generator).
- Đánh giá: đường mã bị ảnh hưởng chạy khi CLI đọc cấu hình (migrate/generate), không nhận dữ liệu người dùng lúc chạy API → rủi ro thực tế thấp, nhưng phải xử lý.
- Quyết định đề xuất: **không** `npm audit fix --force`; CI báo cáo (không chặn); spike nâng Prisma 7 trước Phase 22 (module health-data dùng raw SQL nhiều nhất).

### BD-22 Tạo partition bằng SECURITY DEFINER
- Role ứng dụng `puso_app` không có DDL. Hàm `ensure_monthly_partitions(parent, months_ahead)` thuộc `puso_migrator`, `SECURITY DEFINER`, `search_path` cố định, chỉ nhận bảng partitioned, giới hạn 0–24 tháng; `puso_app` chỉ có EXECUTE. Thay thế: chạy job tạo partition bằng role migrator (cần thêm bí mật trong worker) — bị loại.

### BD-23 JWT EdDSA không dùng thư viện JOSE
- `jose` v6 chỉ là ESM, dự án biên dịch CommonJS. Ký/xác minh Ed25519 có sẵn trong `node:crypto`, nên `AccessTokenService` tự làm phần JWS compact. Bộ xác minh chỉ nhận `alg=EdDSA`, `typ=JWT` và một `kid` đã cấu hình. Header có thêm trường nào (`jku`, `jwk`, `x5u`, `crit`…) thì bị từ chối. Token phải có đủ `iss`/`aud`/`sub`/`sid`/`role`/`iat`/`exp`/`jti` và sống tối đa 1 giờ.
- Khóa nằm trong `JWT_SIGNING_KEYS`, dạng `{"keys":[JWK Ed25519…]}`. Khóa đầu tiên dùng để ký, mọi khóa đều dùng để xác minh. Xoay khóa: tạo bằng `scripts/generate-jwt-key.js '<json cũ>'`, rồi gỡ khóa cũ sau khi đã qua `ACCESS_TOKEN_TTL_SECONDS`.
- Chưa có endpoint JWKS công khai vì hiện chỉ API tự xác minh token của mình. Sẽ thêm khi có bên ngoài cần xác minh.
- Có unit test cho các trường hợp: giả mạo payload, `alg=none`, khóa lạ, header thừa, hết hạn, xoay khóa.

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

## Câu hỏi mở cần chủ sản phẩm / chuyên gia trả lời
1. BD-11 phạm vi ghi thay người thân.
2. Preset mặc định khi chấp nhận lời mời (đề xuất: không cấp gì cho tới khi chủ dữ liệu chọn).
3. Ai được đổi trạng thái cảnh báo / kết thúc SOS thay người dùng.
4. Thời gian người thân còn xem được vị trí sau khi SOS kết thúc.
5. Giới hạn số thành viên gia đình (màn 24 nói "tối đa 5").
6. Nguồn dữ liệu danh bạ bệnh viện/bác sĩ và rating.
7. Clinical owner cho quy tắc cảnh báo, insight, mô hình nguy cơ, nội dung chương trình, danh sách từ khóa khẩn cấp.
8. Nhà cung cấp SMS, push, LLM, hosting (sau đánh giá pháp lý).
9. Tài liệu phần cứng PUSO Watch (DEVICE_INTEGRATION §12) và BD-14.
10. Quy trình xóa tài khoản và xử lý dữ liệu trong backup (pháp lý L1).
11. Quy trình khôi phục khi mất số điện thoại.
