# THREAT MODEL (Phase 16)

> Phương pháp: STRIDE theo luồng dữ liệu + OWASP API Security Top 10 (2023). Đây là mô hình **thiết kế**; chưa có kiểm thử xâm nhập. Mỗi mối đe dọa có biện pháp giảm thiểu đã thiết kế và phase triển khai/kiểm thử (xem `BACKEND_IMPLEMENTATION_PLAN.md`).

## 1. Tài sản cần bảo vệ

| Tài sản | Mức nhạy cảm |
|---|---|
| Số đo sức khỏe, hồ sơ y tế, thuốc, tệp kết quả | Rất cao (dữ liệu cá nhân nhạy cảm) |
| Vị trí khi SOS | Rất cao |
| Quan hệ gia đình + quyền chia sẻ | Cao (quyết định ai xem được gì) |
| Thông tin xác thực (mật khẩu băm, refresh token, OTP) | Rất cao |
| Khóa ký JWT, pepper, khóa KMS | Tối mật |
| Nhật ký audit | Cao (bằng chứng) |
| Danh tính thiết bị PUSO Watch | Cao (giả mạo → dữ liệu sai) |

## 2. Ranh giới tin cậy

1. Internet ↔ API (mọi input từ app là không tin cậy, kể cả `memberId`, `role`, `scope`).
2. Thiết bị ↔ app ↔ API (dữ liệu thiết bị đi qua điện thoại; điện thoại có thể bị root/giả mạo).
3. API ↔ dịch vụ ngoài (SMS, push, LLM, bệnh viện — EXT).
4. API/worker ↔ PostgreSQL/Redis/S3 (mạng nội bộ).
5. Người vận hành ↔ hệ thống production.

## 3. Bảng mối đe dọa

| ID | Mối đe dọa | STRIDE | Kịch bản | Biện pháp giảm thiểu | Rủi ro còn lại | Phase |
|---|---|---|---|---|---|---|
| T01 | **Account takeover** | S | Credential stuffing, dò mật khẩu | argon2id, giới hạn đăng nhập theo tài khoản + IP, khóa tạm, chặn mật khẩu phổ biến, thông báo đăng nhập mới, lỗi chung | Trung bình (chưa có 2FA cho đăng nhập thường) | 19 |
| T02 | **OTP abuse** (SMS pumping, brute force) | S/D | Gửi OTP hàng loạt tới số trả phí; đoán 6 số | 3/15 phút/SĐT, 20/giờ/IP, 5 lần nhập/challenge, hết hạn 5 phút, HMAC lưu trữ, CAPTCHA của nhà cung cấp khi vượt ngưỡng [CẦN XÁC NHẬN], giám sát chi phí SMS | Thấp-Trung bình | 19 |
| T03 | **Token theft** | S | Lấy cắp access/refresh token qua XSS hoặc máy bị nhiễm | Access token chỉ ở bộ nhớ, TTL 10 phút; refresh ở cookie HttpOnly `__Host-`, SameSite=Strict; rotation + reuse detection; CSP chặt; thu hồi theo `sid` | Trung bình (XSS vẫn dùng được token trong phiên) | 19 |
| T04 | **Session fixation / CSRF trên refresh** | S/T | Ép dùng phiên kẻ tấn công; gọi refresh chéo site | Phiên mới sau xác thực; SameSite=Strict + kiểm tra `Origin` + header `X-Requested-With` bắt buộc ở `/auth/refresh`, `/auth/logout` | Thấp | 19 |
| T05 | **IDOR / BOLA** | E/I | Đổi `memberId`, `recordId`, `alertId` trong URL | Mọi truy vấn qua `AccessService.authorize()` + điều kiện `subject_user_id` ở tầng repository; 404 khi không liên quan; test ma trận tự động cho mọi endpoint | Thấp nếu test đủ | 20, 21 |
| T06 | **Family permission abuse** | E | Người thân tự nâng quyền của mình; người thân trả lời yêu cầu dữ liệu thay cho chủ thể | Chỉ chủ thể cấp/thu hồi; caregiver không sửa grant; `PUT /me/grants/...` chỉ áp dụng cho dữ liệu của chính người gọi; audit mọi thay đổi | Thấp | 21 |
| T07 | **Lạm dụng sau quan hệ chấm dứt** | E/I | Người thân đã bị xóa khỏi gia đình vẫn xem dữ liệu | Xóa thành viên → thu hồi grant trong cùng transaction; không cache quyền ở MVP | Thấp | 21 |
| T08 | **Người chăm sóc ép buộc** | E | Người thân kiểm soát điện thoại của người cao tuổi để tự cấp quyền | Thông báo tới chủ thể mỗi khi grant thay đổi; nhật ký truy cập 21b; quyền thu hồi bất kỳ lúc nào | Trung bình (vấn đề xã hội, không giải được bằng kỹ thuật) | 21 |
| T09 | **Unauthorized health data access** bởi người vận hành | I | Nhân viên truy vấn DB trực tiếp | Không cấp quyền DB production cho cá nhân; truy cập khẩn qua quy trình break-glass có audit; role `puso_readonly` chỉ cho metrics tổng hợp | Trung bình | 31 |
| T10 | **Doctor/provider access abuse** | I/E | Bệnh viện xem vượt phạm vi hoặc quá thời hạn | Grant provider có `expires_at`, scope tối thiểu, gắn với `data_request` đã được chủ thể đồng ý; audit; tài khoản provider **chưa có** ở MVP | Thấp (MVP), cần đánh giá lại khi có portal | 26 |
| T11 | **Device spoofing** | S/T | Ứng dụng giả gửi dữ liệu nhân danh thiết bị | Ingestion chỉ chấp nhận thiết bị có `device_assignment` hiệu lực của người gọi; MVP ghi `verification=device_reported` (dữ liệu do app chuyển tiếp, chưa ký tại thiết bị); ký dữ liệu tại thiết bị cần tài liệu phần cứng [EXT] | **Cao** cho tới khi có xác thực thiết bị | 23 |
| T12 | **Device ownership transfer** | E/I | Đồng hồ cũ bán lại vẫn gửi dữ liệu vào tài khoản cũ / người mới xem dữ liệu cũ | Gỡ gán → đóng assignment, chặn ingest; dữ liệu gắn với `subject_user_id` tại thời điểm đo, không gắn theo thiết bị; ghép đôi lại yêu cầu xác nhận tại thiết bị [EXT] | Trung bình | 23 |
| T13 | **Replay attack** | T | Gửi lại lô ingest/SOS/booking | `Idempotency-Key` + `idempotency_key` unique theo subject; JWT `exp` ngắn; presigned URL hết hạn nhanh | Thấp | 22, 23 |
| T14 | **Fake / sai giá trị dữ liệu sức khỏe** | T | Nhập thủ công giá trị vô lý để kích cảnh báo/ để giấu bệnh | Kiểm tra phạm vi kỹ thuật (`OUT_OF_TECHNICAL_RANGE`); ghi `source`, phân biệt manual vs device trên UI; cảnh báo từ dữ liệu thủ công được gắn nhãn | Trung bình | 22 |
| T15 | **Malicious file upload** | T/E | PDF chứa mã độc, polyglot, ảnh lớn | Whitelist mime + magic bytes, ≤ 15 MB, ClamAV, chỉ tải về khi `clean`, `Content-Disposition: attachment`, bucket riêng không thực thi | Thấp-Trung bình | 25 |
| T16 | **Insecure direct file URL** | I | Chia sẻ/đoán URL S3 | Bucket private, object key ngẫu nhiên, presigned GET 60 s tạo sau kiểm tra quyền | Thấp | 25 |
| T17 | **Insecure report sharing** | I | Link chia sẻ báo cáo bị lộ | Token 256-bit chỉ lưu hash, hạn ≤ 90 ngày, thu hồi được, snapshot (không phải dữ liệu sống), đếm lượt xem, audit; không index (`X-Robots-Tag: noindex`) | Trung bình (ai có link đều xem được trong thời hạn) | 26 |
| T18 | **Notification data leakage** | I | Nội dung push hiển thị trên màn hình khóa | Push/SMS không chứa giá trị đo hay chẩn đoán; chỉ "có cảnh báo mới" | Thấp | 24 |
| T19 | **Location privacy** | I | Lưu/lộ vị trí người dùng | Chỉ thu khi SOS + consent; chỉ người nhận SOS và chủ thể xem; xóa sau 90 ngày | Thấp | 24 |
| T20 | **False SOS** | T/D | SOS giả gây hoảng loạn hoặc spam | Đếm ngược + hủy (13a, đã có UI); giới hạn tần suất; nhãn "chưa có điều phối cấp cứu" rõ ràng; không gọi 115 tự động | Trung bình | 24 |
| T21 | **Missed SOS** | D | SOS không tới người thân (push lỗi, mạng yếu) | Outbox + retry, đa kênh (push + SMS fallback [EXT]), trạng thái giao từng người nhận, hướng dẫn tự gọi 115 luôn hiển thị | **Cao** — không bảo đảm được khi không có mạng | 24 |
| T22 | **Missed critical alert** | D | Rule engine/worker dừng, cảnh báo không phát | Healthcheck worker, cảnh báo vận hành khi hàng đợi tồn > ngưỡng, alert hiển thị khi mở app kể cả push lỗi; tuyên bố rõ PUSO không phải hệ thống giám sát y tế | Cao (về bản chất sản phẩm) | 24, 31 |
| T23 | **AI prompt injection** | T/I | Người dùng (hoặc nội dung tài liệu tải lên) điều khiển LLM tiết lộ dữ liệu người khác | LLM chỉ nhận ngữ cảnh đã lọc theo quyền của người gọi; không có tool nào cho LLM truy vấn DB; system prompt cố định; không đưa nội dung tệp vào prompt ở MVP | Trung bình | 27 |
| T24 | **AI hallucination / lời khuyên y tế sai** | T | LLM đưa chẩn đoán, liều thuốc, xác suất | Guardrails đầu vào/ra (AI_INTEGRATION §5), cấm sinh xác suất/chẩn đoán/liều, câu trả lời có disclaimer, chuyển hướng khẩn cấp; xác suất nguy cơ chỉ từ mô hình được phê duyệt | Trung bình | 27 |
| T25 | **Mô hình nguy cơ sai/thiên lệch** | T | Model đánh giá sai nhóm người cao tuổi Việt Nam | Không triển khai model khi chưa được thẩm định; `not_available`; versioning, monitoring drift, human oversight | Cao cho tới khi có thẩm định | 28 |
| T26 | **Data poisoning** | T | Dữ liệu giả làm lệch baseline/model | Baseline/rule loại `quality=poor`, dữ liệu manual tách nguồn; huấn luyện model (ngoài phạm vi) chỉ trên dữ liệu đã kiểm duyệt | Trung bình | 22, 28 |
| T27 | **Audit tampering** | R/T | Xóa dấu vết truy cập | Append-only (trigger chặn UPDATE/DELETE, quyền DB), xuất định kỳ sang storage bất biến (object lock) ở prod | Thấp | 20, 31 |
| T28 | **Third-party data leakage** | I | SMS/push/LLM/ bệnh viện nhận dư dữ liệu | Tối thiểu dữ liệu gửi đi; LLM nhận dữ liệu đã giảm định danh (không tên, không SĐT); DPA với nhà cung cấp [CẦN XÁC NHẬN pháp lý L3] | Trung bình | 24, 27 |
| T29 | **Secrets leakage** | I | Commit khóa, log khóa | `.env` gitignore, secret scanning trong CI (gitleaks), zod config, redaction pino | Thấp | 18 |
| T30 | **Dependency vulnerabilities** | E | Gói npm có lỗ hổng | `npm audit` trong CI (không `--force` tự động), Dependabot, lockfile, image base tối thiểu | Trung bình | 18 |
| T31 | **Mass assignment** | E/T | Gửi `role`, `subjectUserId`, `status` trong body | zod schema `strict()` cho mọi DTO, server tự gán owner từ token | Thấp | 18 |
| T32 | **Excessive data exposure** | I | API trả dư trường (ghi chú, liên hệ) cho người không có scope | Serializer theo scope (tương đương `redactMember`), test snapshot response theo vai trò | Thấp | 21 |
| T33 | **Resource exhaustion / DoS** | D | Truy vấn chuỗi 5 năm, lô lớn | Giới hạn khoảng thời gian/resolution, page size ≤ 100, body ≤ 1 MB, rate limit, statement timeout DB | Trung bình | 18, 22 |
| T34 | **Enumeration** | I | Dò số điện thoại đã đăng ký qua register/recovery/invite | Phản hồi đồng nhất 202; lời mời không tiết lộ người nhận có tài khoản | Thấp | 19, 21 |
| T35 | **Insider: người vận hành sửa dữ liệu** | T/R | Sửa số đo/hồ sơ | Không có endpoint admin sửa dữ liệu sức khỏe ở MVP; thay đổi DB chỉ qua migration có review | Thấp | 31 |
| T36 | **Khóa tài khoản người khác (lockout DoS)** | D | Biết SĐT nạn nhân, cố tình nhập sai mật khẩu để khóa | (19.1, BD-30) khóa theo cặp (tài khoản, IP); throttle tài khoản chỉ sau 20 lần/giờ và tăng dần; đăng nhập OTP và khôi phục vẫn dùng được khi bị throttle; SMS báo khóa ≤ 1/giờ | Thấp-Trung bình (kẻ có nhiều IP vẫn gây throttle mật khẩu; nạn nhân dùng OTP) | 19.1 |
| T37 | **Mất/ngắt Redis làm vô hiệu thu hồi phiên** | S/E | Redis bị flush hoặc failover, đánh dấu `revoked` mất → access token cũ dùng lại được | (19.1, BD-29) PostgreSQL là nguồn sự thật; cache trống → hỏi DB; DB lỗi → từ chối; test cache loss + fail closed | Thấp | 19.1 |
| T38 | **Lộ OTP qua hàng đợi/log** | I | Người đọc được Redis/BullMQ thấy mã OTP và SĐT | (19.1, BD-28) job không có SĐT; mã niêm phong AES-256-GCM (khóa HKDF từ pepper, AAD = challengeId); job xóa khi xong; mã chỉ in log ở `development` | Thấp (kẻ có cả Redis lẫn pepper vẫn mở được — pepper nằm trong secret store) | 19.1 |
| T39 | **Tài khoản bị tạm ngưng vẫn dùng token cũ** | E | Tạm ngưng/xóa tài khoản nhưng access token 10 phút còn hiệu lực | (19.1) `setAccountStatus` thu hồi mọi phiên trong cùng transaction; guard kiểm tra `users.status` khi hỏi DB; OTP login không bỏ qua tạm ngưng (403 sau khi mã đúng) | Thấp | 19.1 |
| T40 | **Đặc tả API lệch với mã (inventory)** | I | Endpoint ẩn hoặc public ngoài ý muốn | (19.1, BD-27) test route ↔ spec hai chiều, `@Public` ↔ `security: []`, validate mọi trao đổi integration | Thấp | 19.1 |
| T41 | **Mass assignment trên hồ sơ** | E | PATCH/PUT kèm `role`, `status`, `userId`, `phoneVerifiedAt` | (Phase 20) schema `strict` + allowlist; test 11 payload bị 422 và DB không đổi | Thấp | 20 |
| T42 | **Yêu cầu xóa tài khoản trái phép** | T/D | Kẻ có access token đánh cắp xóa tài khoản | (Phase 20, BD-33) cần mật khẩu hiện tại; sai 5 lần → 429 + audit; giao dịch duy nhất; hiệu lực chỉ là ngắt truy cập, chưa xóa dữ liệu | Trung bình | 20 |
| T43 | **Giả mạo/ghi đè bằng chứng đồng thuận** | R/T | Sửa hoặc xóa bản ghi đồng thuận để chối bỏ | (Phase 20, BD-34) trigger chặn UPDATE/DELETE cho mọi role; test cả `puso_app` và migrator; bản ghi lưu phiên bản văn bản | Thấp | 20 |
| T44 | **Đồng thuận trên văn bản chưa duyệt** | R | Ghi nhận đồng ý với văn bản nháp như thật | (Phase 20) version 0 bị từ chối khi cấp ở staging/production; `textVersion` phải khớp; phụ thuộc pháp lý L1 vẫn mở | Trung bình | 20 |
| T45 | **Lộ nhật ký nội bộ qua `/me/access-log`** | I | Trả IP, request id, chi tiết, sự kiện bảo mật của người khác | (Phase 20, BD-36) phép chiếu cố định 6 trường, chỉ `data.*` của người khác; test không lộ trường ẩn | Thấp | 20 |
| T46 | **Đua giữa yêu cầu xóa và refresh/yêu cầu song song** | E | Refresh đồng thời để giữ phiên sống; hai yêu cầu xóa | (Phase 20) khóa hàng `users` + chỉ mục duy nhất yêu cầu `pending`; test song song: đúng một yêu cầu, không còn phiên chưa thu hồi | Thấp | 20 |
| T47 | **Mật khẩu lọt vào kho idempotency** | I | Băm body chứa mật khẩu lưu trong `idempotency_keys` | (Phase 20) endpoint xóa tài khoản không dùng `Idempotency-Key` | Thấp | 20 |

> **Grace period cho refresh token: không áp dụng.** Cho phép token vừa xoay dùng lại trong N giây sẽ làm T03 (kẻ lấy cắp cookie dùng song song) không bị reuse detection phát hiện trong cửa sổ đó. Lỗi đua giữa các tab được xử lý phía client (FRONTEND_API_MAPPING §3.1).

## 4. OWASP API Top 10 (2023) — đối chiếu

| OWASP | Mối đe dọa liên quan |
|---|---|
| API1 BOLA | T05, T06, T07 |
| API2 Broken Authentication | T01–T04, T34, T36, T37, T39 |
| API3 Broken Object Property Level Authorization | T31, T32 |
| API4 Unrestricted Resource Consumption | T02, T33 |
| API5 Broken Function Level Authorization | T06, T10 |
| API6 Unrestricted Access to Sensitive Business Flows | T02, T20 |
| API7 SSRF | Không có endpoint nhận URL từ người dùng ở MVP |
| API8 Security Misconfiguration | T29, DEPLOYMENT §6 (headers, CORS) |
| API9 Improper Inventory Management | T40 — openapi.yaml viết tay + kiểm thử hợp đồng (BD-27) |
| API10 Unsafe Consumption of APIs | T28; validate phản hồi SMS/LLM/HIS bằng zod |

## 5. Rủi ro còn lại cao — cần quyết định của chủ sản phẩm
1. **T11 Device spoofing**: cần tài liệu phần cứng về xác thực/ký dữ liệu tại thiết bị.
2. **T21/T22 SOS & cảnh báo bị lỡ**: cần đối tác SMS dự phòng, cam kết dịch vụ, và lời tuyên bố giới hạn rõ ràng trong app.
3. **T25 Mô hình nguy cơ**: cần thẩm định lâm sàng trước khi hiển thị bất kỳ con số nguy cơ nào.
4. **T08 Người chăm sóc ép buộc**: cần thiết kế quy trình hỗ trợ/khiếu nại.

## Phase 21 — mối đe dọa đã xử lý / còn lại
| Mối đe dọa | Biện pháp | Còn lại |
|---|---|---|
| IDOR/BOLA trên `{memberId}` | PEP gọi `authorize` trước truy xuất; ID lấy từ principal; test ma trận | — |
| Dò sự tồn tại người dùng/quan hệ | 404 đồng nhất; lời mời luôn 202, `counterpartName: null` | Dò qua timing đã giảm (một đường mã), không chứng minh |
| Leo thang/ủy quyền tiếp | CHECK `granted_by = subject`; yêu cầu quyền chỉ duyệt mức `read`; không `guardian` | `read_write` chưa có thao tác ghi |
| Grant tồn tại sau khi rút đồng thuận/gỡ quan hệ | Hook cùng giao dịch + kiểm đồng thuận mỗi quyết định + khóa tư vấn | Cửa sổ in-flight ≈ mili-giây (đã ghi) |
| Khuếch đại log audit bằng thăm dò | Chỉ ghi khi có quan hệ; 1/5 phút/(actor, subject, scope) | Redis lỗi ⇒ ghi lại (bị chặn bởi giới hạn người dùng) |
| Chiếm lời mời bằng cách đăng ký số | Phải là chủ số **đã xác thực**; TTL 7 ngày | Số điện thoại tái cấp trong 7 ngày (BD-38) |
| Chiếm email chưa xác minh | Email không còn là định danh (BD-37) | Chưa có xác minh email |
| Lỗ hổng OS trong image | Nâng cấp, gỡ công cụ, uid 1000, bỏ setuid | 17 phát hiện chưa vá (chặn production) |

## Phase 22 — mối đe dọa đã xử lý / còn lại (health-data)

| Mối đe dọa | Biện pháp | Còn lại |
|---|---|---|
| IDOR/BOLA qua `{memberId}`, `{measurementId}` | `authorize` trước mọi đọc/ghi; id số đo của người khác → 404 không phân biệt; truy vấn ràng buộc chủ thể đã được phép | — |
| Ghi dữ liệu thay người khác (kể cả grant `read_write`) | `granteeWrite=false`, test 403 + không thay đổi dòng nào | Mở ghi thay người thân cần BD-11 |
| Giả mạo nguồn thiết bị / "đã xác minh" | Nguồn do kênh quyết định, schema strict, CHECK DB; ingest tắt mặc định, cấm ở staging/production | Danh tính thiết bị thật: Phase 23 |
| Phát lại/gửi trùng/đua | `Idempotency-Key`, `measurement_keys` toàn cục, `ingestion_batches`, khóa tư vấn, test đồng thời | — |
| Làm sai số liệu tổng hợp (đếm đôi, mất dữ liệu đến muộn) | Rollup tính lại từ số đo thô; so sánh với phép tính độc lập | — |
| Giá trị độc (NaN/Infinity/đơn vị lạ/BP phi lý/thời gian tương lai) | `validateRecord` + CHECK DB; từ chối không lưu | — |
| Khuếch đại/DoS qua truy vấn lớn | Giới hạn khoảng/độ phân giải/điểm, lô 500, rate limit, `LIMIT` | Phase 30: k6 cục bộ đạt p95 < 300 ms ở 240 VU, không 5xx; chưa có tải production |
| Rò rỉ giá trị qua audit/log/lỗi | Audit và phản hồi từ chối không chứa giá trị (test) | Log hạ tầng chưa kiểm toán đầy đủ |
| Mất dữ liệu do thiếu partition | Partition DEFAULT + job hằng ngày + hàm chuyển dòng | Cần cảnh báo vận hành khi DEFAULT có dòng (Phase 31) |
| Lưu giữ vô thời hạn dữ liệu sức khỏe | — | **Chưa có chính sách lưu giữ/xóa (pháp lý, câu hỏi mở 10)** |

## Phase 24 — mối đe dọa đã xử lý / còn lại (alerts, notifications, emergency)

| Mối đe dọa | Xử lý | Bằng chứng |
|---|---|---|
| Cảnh báo lâm sàng bịa/nhầm ngưỡng gây hoang mang hoặc chủ quan | Registry rỗng; chỉ quy tắc `approved`+`enabled` chạy; không evaluator production; quy tắc đã duyệt bất biến, có version | `alerts.spec`, `phase24.spec` |
| Quy tắc bị sửa lén/bật khi chưa duyệt | CHECK + trigger ở DB; `puso_app` chỉ đọc | `alerts.spec`, `migrations.spec` |
| SOS kích hoạt kép/đồng thời → hai sự kiện, thông báo trùng | partial unique index, khóa hàng, source key | `emergency-sos.spec` |
| Người không liên quan đọc/hủy/xác nhận SOS, đọc thông báo/thẻ y tế (thay id) | AccessPolicy + 404 đồng nhất; thông báo kiểm quyền lúc đọc | `emergency-sos.spec`, `notifications.spec` |
| Lộ vị trí sau khi rút đồng thuận / cho người chỉ-liên-hệ | kiểm đồng thuận lúc đọc + xóa trong hook rút đồng thuận + xóa sau 30 ngày; liên hệ không thấy vị trí | `emergency-sos.spec` |
| Giả vờ đã báo cấp cứu / đã gửi SMS | hằng `not_supported`, trạng thái kênh trung thực, timeline `contact_notify_failed`, mẫu không nói "đã gọi" | `emergency-sos.spec`, `phase24.spec` |
| Lộ PHI qua thông báo/push/log/audit | không lưu văn bản; render lúc đọc; bộ lọc khóa payload/audit; không tọa độ trong log | `notifications.spec`, `phase24.spec` |
| Hàng đợi chung chặn SOS | hàng đợi/worker riêng, relay ưu tiên, giám sát tuổi job | `queue-priority.spec` |
| Dò tài khoản qua danh sách liên hệ | `linkedUserId` chỉ nhận tài khoản đã có quan hệ; lỗi đồng nhất | `emergency-sos.spec` |
| Chiếm phiên mà người dùng không biết (refresh reuse) | thông báo bảo mật một lần, không token | `notifications.spec` |
| Tài khoản bị đình chỉ/chờ xóa vẫn kích hoạt hoặc nhận SOS | từ chối qua AccessPolicy; không nằm trong danh sách người nhận | `emergency-sos.spec` |

**Còn lại (cần quyết định/nhà cung cấp):** người nhận SOS chỉ nhận được khi mở ứng dụng (không push/SMS) — rủi ro an toàn thật; liên hệ ngoài PUSO không thể báo; không điều phối cấp cứu; hộp thư phụ thuộc mạng/pin của người nhận; thời gian đếm ngược mặc định và việc không tự hủy; chưa có cảnh báo vận hành khi hàng đợi chậm (chỉ có chỉ số).

## Phase 25 — mối đe dọa đã xử lý / còn lại (medications, records, files)
| Mối đe dọa | Xử lý | Còn lại |
|---|---|---|
| Tệp độc hại / mã độc | ClamAV trước mọi phân tích; cách ly `quarantine/` → `clean/`; fail-closed; magic bytes; gỡ metadata ảnh; tải dạng attachment | Chữ ký cũ/không phát hiện được; PDF có nội dung chủ động; EICAR nhúng không bị phát hiện; clamd tốn RAM (~1 GB) |
| IDOR/BOLA trên hồ sơ, tệp, thuốc, liều | `AccessPolicy` + 404 đồng nhất; truy vấn lọc chủ trong SQL; test người lạ/grant thiếu scope/thu hồi | — |
| Lộ URL tải | TTL 60 s, không log URL, attachment | Không thu hồi được trong ≤60 s; URL chuyển tiếp dùng được (BD-59) |
| Path traversal / thay khóa đối tượng | Khóa do server sinh + `assertSafeKey`; tên tệp làm sạch | — |
| Thay tệp sau khi tải (TOCTOU) | HEAD kiểm kích thước; quét sau hoàn tất; hash ghi lại; `clean/` là bản sao đã quét | — |
| Lạm dụng tải lên/DoS lưu trữ | 15 MiB, 3 loại, 20 upload chưa xong/giờ, dọn upload bỏ dở 24 giờ, **hạn mức dung lượng/chủ dữ liệu (BD-91, Phase 31)**; 15 MiB và 8 lượt quét song song đã đo (clamd ≈ 950 MiB RAM) | Hạn mức 1 GiB là mặc định kỹ thuật chưa được sản phẩm duyệt; chưa có tải nhiều node/nhiều người dùng thật; PDF có nội dung chủ động chỉ dựa vào ClamAV + `attachment` |
| Sai lệch DB ↔ bucket | Thứ tự ghi `clean/` → DB → xóa quarantine; thiếu object ⇒ 409; sao lưu cùng nhau | Rác trong bucket sau crash (không phục vụ) |
| Tuân thủ giả (thuốc) | `missed` ≠ bằng chứng; công thức công khai; hiệu chỉnh có ghi vết; không ngưỡng tốt/xấu | Người dùng có thể xác nhận sai (tự khai); không xác minh |
| Rò dữ liệu thuốc qua audit/thông báo | Audit không chứa tên/liều; nhắc dựng lúc đọc | — |

## Phase 26 — mối đe dọa đã xử lý / còn lại
- **Đã xử lý:** đoán/lộ token link (256-bit, hash, rate limit, 404 đồng nhất); báo cáo cũ lộ dữ liệu sau khi thu hồi quyền (lọc lại mỗi lần đọc); đặt trùng slot (unique một phần); dữ liệu giả lập lọt vào production (cờ + kiểm tra môi trường); chương trình bị sửa sau khi duyệt (trigger); lộ URL link qua sổ idempotency (bỏ `Idempotency-Key`).
- **Còn lại:** người cầm link đọc được bản chụp tới khi hết hạn/thu hồi (chủ ý — chỉ thu hồi được từ phía PUSO); snapshot chứa dữ liệu đã đồng ý tại thời điểm tạo (lọc lại giảm nhưng không thể "quên" dữ liệu của chính chủ); không có phía cơ sở nên chưa có mối đe dọa từ principal cơ sở (sẽ cần mô hình danh tính khi tích hợp).

## Phase 27 — AI
- **Đã xử lý (kiểm chứng bằng bộ điều hợp xác định/thù địch):** nhồi lệnh qua tin nhắn; hỏi dữ liệu người khác; mô hình rò id/SĐT/email; đầu ra xác suất/chẩn đoán/liều/ngừng thuốc; rút consent hoặc thu hồi quyền giữa chừng; nhà cung cấp lỗi/timeout; hội thoại hết hạn.
- **Còn lại / không kiểm chứng:** hành vi của **mô hình thật** (deny-list là nỗ lực tốt nhất; diễn đạt vòng như "huyết áp có thể cao nguy hiểm" không bị bắt); từ khóa khẩn cấp chưa được duyệt (có thể thiếu/thừa); rò thông tin qua chính văn bản hợp lệ của dữ liệu người dùng; chi phí/lạm dụng ngoài 30 tin/giờ; truyền dữ liệu cho nhà cung cấp ngoài (cần L2/L3, chưa có).

## Phase 28 — nguy cơ
| Mối đe dọa | Biện pháp | Còn lại |
|---|---|---|
| Hiển thị điểm "cho đẹp" khi chưa có model | trigger DB + mặc định `not_available` + schema không có số; test | cần review khi thêm model |
| Kết quả dev/fixture bị coi là đã duyệt | `source`, `validation_status`, kiểm `environment`; env cấm fixture ở staging/production | — |
| Engine bị giả mạo/trả sai | token, mạng riêng, kiểm schema + model + môi trường | mTLS ở production (Phase 31) |
| Rò dữ liệu sức khỏe tới dịch vụ ngoài | chỉ URL mạng riêng trừ khi pháp lý duyệt | — |
| Rút consent trong lúc tính | kiểm lại trước khi lưu/trả | — |
