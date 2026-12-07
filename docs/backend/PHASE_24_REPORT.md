# PHASE 24 REPORT — Alerts, Notifications, Emergency

**Ngày:** 2026-12-07 • **Nền:** HEAD `2b342e6` (hoãn Phase 23) • **Frontend:** giữ nguyên RC `ee7f3eb` (không sửa) • **Trạng thái:** 🟡 **triển khai cục bộ có giới hạn, KHÔNG sẵn sàng production**; CI GitHub **chưa chạy** (chưa push).

Mọi số liệu là kết quả chạy thật trên máy dev (PostgreSQL 16 + Redis trong Docker, Windows 11). Dữ liệu hoàn toàn tổng hợp. Không có nhà cung cấp SMS/push, không điều phối cấp cứu, không dịch vụ trả phí, không push/deploy.

## 1. Tóm tắt điều hành

* 21 operation `x-implemented` mới (tổng **78**): alerts 4, emergency 11, notifications 6. Mỗi operation có ít nhất một trao đổi 2xx được kiểm chứng với `openapi.yaml`; lỗi theo RFC 9457.
* **Registry quy tắc cảnh báo rỗng** (quyết định chủ dự án): không cảnh báo lâm sàng tự động, không ngưỡng huyết áp/nhịp tim/SpO2/đường huyết/đột quỵ nào được bịa. Cảnh báo kỹ thuật thiết bị hoãn cùng Phase 23 (BD-50).
* Thông báo trong ứng dụng là **thật, phía máy chủ**. SMS/push chỉ có **ranh giới adapter** trung thực: trạng thái `not_supported`/`failed`, không bao giờ `sent`/`delivered` khi chưa gửi.
* SOS: đếm ngược → kích hoạt → kết thúc/hủy; `dispatchStatus` là hằng `not_supported` (PUSO **không** gọi cấp cứu).
* 1 migration tiến mới `20261208000000_alerts_notifications_emergency` (11 bảng, không seed). Không sửa migration đã commit.
* **Tiêu chí chấp nhận gốc "SOS end-to-end trên staging với 2 tài khoản" qua kênh ngoài: CHƯA ĐẠT.** Chỉ có bài test hai tài khoản trong ứng dụng (§9).
* **Chưa sẵn sàng production**: xem §13.

## 2. Ma trận truy vết yêu cầu → triển khai

| Yêu cầu | Triển khai | Bằng chứng |
|---|---|---|
| Registry quy tắc, chỉ `approved`+`enabled` chạy, rỗng | `alert_rules` (CHECK + trigger bất biến, `puso_app` chỉ đọc) | `alerts.spec`, `phase24.spec`, `migrations.spec` |
| Vòng đời cảnh báo, dedup/cooldown | `health_alerts`, `alert_events` (chỉ-thêm), partial unique 1 cảnh báo mở/điều kiện | `alerts.spec` (24) |
| Đường ống thông báo: tạo ≠ gửi ≠ xác nhận | `notifications`, `notification_deliveries`, `UNIQUE(recipient, source_key)`, sweep thử lại ≤ 3 | `notifications.spec` (18) |
| Hộp thư trong ứng dụng, đọc/đọc-hết/đếm | 6 operation notifications; quyền kiểm lại lúc đọc | `notifications.spec` |
| Ranh giới adapter SMS/push trung thực | `UnavailableChannelAdapter`; không `delivered` | `emergency-sos.spec`, `phase24.spec` |
| Vòng đời SOS, một sự kiện mở/người, đồng thời | `emergency_events` + partial unique, khóa hàng, `Idempotency-Key` | `emergency-sos.spec` |
| Mô hình người nhận (quan hệ ≠ grant ≠ liên hệ ≠ tùy chọn ≠ quyền khẩn cấp) | `recipients.ts`: grant `sos` hiện hành ∪ liên hệ đã liên kết; chụp ảnh + kiểm lại lúc đọc | `emergency-sos.spec` |
| Đồng thuận vị trí | `emergency_location`; xóa khi rút đồng thuận; xóa sau 30 ngày | `emergency-sos.spec` |
| Liên hệ khẩn cấp, thẻ y tế | `contacts.service.ts`, `medical-card.service.ts` | `emergency-sos.spec` |
| M-4: thông báo tái sử dụng refresh token | `security.session.reuse_detected` → `security.refresh_reuse` | `notifications.spec` |
| Ưu tiên hàng đợi + giám sát | queue/worker `emergency-events`, relay lấy `emergency.%` trước, `queue-monitor.ts` | `queue-priority.spec` (3) |
| AccessPolicy, riêng tư | `alert`/`sos_event`/`medical_card`, `granteeWrite:false` (BD-46) | `alerts`, `emergency-sos`, `phase24.spec` |
| Migration tiến, trống/nâng cấp/bất biến/drift/index SQL/role/backup-restore | xem §4 | `migrations.spec` (8), `db:immutable`, `db:drift` |
| OpenAPI/hợp đồng | `request-bodies.ts` + `openapi:sync` | cổng phủ hợp đồng, `contract.spec` |
| Ánh xạ frontend (không sửa frontend) | `FRONTEND_API_MAPPING.md` §3.5 | tài liệu |
| Test hai tài khoản A/B/C | §9 | `emergency-sos.spec` |

## 3. Quyết định chủ dự án đã áp dụng

Registry rỗng; không cảnh báo thiết bị; thông báo trong ứng dụng thật; nhà cung cấp SMS/push hoãn; SOS lifecycle triển khai; không điều phối thật; staging acceptance gốc giữ **chưa đạt**.

## 4. Schema và migration

Migration `20261208000000_alerts_notifications_emergency` (migration thứ 11): `alert_rules`, `health_alerts`, `alert_recipients`, `alert_events`, `notifications`, `notification_deliveries`, `notification_preferences`, `emergency_events`, `emergency_timeline_entries`, `emergency_recipients`, `emergency_contacts`. Partial unique index, CHECK và trigger chỉ ở SQL (được `migrations.spec` canh); cột `interval`/`tstzrange` dùng `Unsupported`. Không có hàng seed. Kiểm chứng: `db:status` 11 migrations, up to date; `db:immutable` 10 migration đã commit không đổi; `db:drift` không lệch; `migrations.spec` 8 test (DB trống, nâng cấp từ Phase 22, index SQL, quyền role, backup/restore).

## 5. Cảnh báo (alerts)

Trạng thái: `new → acknowledged | follow_up | resolved`; `acknowledged → follow_up | resolved`; `follow_up → resolved`; `resolved` là cuối (409 `INVALID_STATE_TRANSITION` cho bước không hợp lệ); chỉ chủ dữ liệu đổi trạng thái; người có grant `alerts` chỉ đọc (kiểm lại mỗi lần). Quy tắc đã duyệt bất biến theo version. Registry rỗng ⇒ không bao giờ có cảnh báo tự động; không có evaluator production.

## 6. Thông báo

Tạo ≠ gửi ≠ xác nhận. Văn bản **không lưu**, dựng lúc đọc từ mẫu; quyền kiểm lại lúc đọc theo `(about_subject_id, about_scope)` hoặc liên hệ khẩn cấp. Trạng thái kênh: `queued/sent/failed/suppressed/not_supported`. Giờ yên tĩnh; tắt in-app không làm im thông báo khẩn cấp/hệ thống. Lưu giữ 180 ngày. Payload outbox chỉ có id.

## 7. SOS

`create → countdown (mặc định 3 s) → activate → active → resolve`; hủy từ countdown/active; không tự hủy; đọc được 24 giờ sau khi kết thúc. Mỗi người một SOS mở (partial unique). `trigger:'device'` → 422. Tài khoản `suspended`/`deletion_pending` không thực hiện và không là người nhận.

**Người nhận** = grant `sos` hiện hành ∪ liên hệ đã liên kết; quan hệ gia đình, grant scope khác, hay chỉ số điện thoại **không** làm ai thành người nhận. Liên hệ chỉ-liên-hệ thấy bản giới hạn (không vị trí, không `detail`/`recipients`) và được xác nhận (`acknowledge`, operation cộng thêm, BD-57).

**Vị trí:** cần đồng thuận `emergency_location` (403 `CONSENT_REQUIRED`), chỉ khi `active`, thay điểm trước, xóa khi rút đồng thuận và sau 30 ngày; tọa độ không vào audit/log.

**Thẻ y tế:** chỉ dữ liệu tự khai; bệnh nền/dị ứng cần thêm scope `records` (nếu không `[]` + `redacted:['records']`); thuốc `[]`; không nhà cung cấp.

## 8. Giám sát hàng đợi

Chỉ số: `puso_queue_waiting`, `puso_queue_active`, `puso_queue_retrying`, `puso_queue_failed`, `puso_queue_oldest_waiting_age_seconds`, `puso_queue_processing_ms_avg`, `puso_outbox_unpublished`, `puso_outbox_oldest_unpublished_age_seconds` (+ `/internal/queue-stats`). Đo **tổng hợp**: tồn 240 sự kiện thường × 150 ms; sự kiện `emergency.*` chèn sau cùng được xử lý sau **29–234 ms** qua các lần chạy (lần cuối 115 ms), khi 0 sự kiện thường đã xong. Không cam kết SLA; chưa có ngưỡng/cảnh báo vận hành (Phase 31).

## 9. Bằng chứng SOS hai tài khoản (A kích hoạt, B được báo, C không)

`emergency-sos.spec` — kịch bản A/B/C: A tạo và kích hoạt; B (grant `sos`) nhận đúng một thông báo (exactly-once qua redelivery/crash), thấy sự kiện + vị trí khi còn đồng thuận, xác nhận được; C (người lạ/quan hệ không scope) không nhận, đọc sự kiện/thông báo/thẻ y tế bị 404/403; hủy khi đếm ngược không báo ai; thu hồi grant ẩn ngay; kích hoạt đồng thời tạo đúng 1 sự kiện; `Idempotency-Key` phát lại. Kênh ngoài báo `not_supported`, timeline ghi `contact_notify_failed`. **Đây là bằng chứng trong ứng dụng, không phải giao qua SMS/push thật.**

## 10. Kết quả kiểm thử (chạy thật, lệnh riêng, không qua pipeline)

| Bước | Kết quả |
|---|---|
| `npm run lint` (backend) | exit 0 |
| `npm run typecheck`, `npm run build` | exit 0 / exit 0 |
| Unit `npm test` | **130 passed** (6 suite; baseline 110) |
| Integration `npm run test:int` | **367 passed**, 19 suite (baseline 295; +72: alerts 24, emergency-sos 26, notifications 18, queue-priority 3, migrations +1) |
| `prisma validate`, `db:status`, `db:immutable`, `db:drift` | exit 0 (11 migrations; 10 bất biến; không drift) |
| Frontend `lint`, `typecheck`, `test` | exit 0; **142/142** (không đổi) |
| `npm audit --omit=dev` | **0** lỗ hổng |
| `npm audit` đầy đủ | exit 1: 20 moderate (devDependencies, như baseline; không `audit fix --force`) |
| Docker build `runtime`, `migrate` (tag `p24`) | exit 0 / exit 0 |
| Gitleaks (git; `src`, `test`, `prisma`, `docs/backend`) | không phát hiện |
| Trivy HIGH/CRITICAL, **không** `--ignore-unfixed` | **17 phát hiện / image (7 CVE phân biệt)** — như baseline, exit 1 |
| Trivy `--ignore-unfixed` | 0 / image, exit 0 |
| CI từ xa | **không chạy** |

Ghi chú trung thực về độ ổn định: trong lúc chạy cổng đã gặp và xử lý (a) `health-access` "suspended viewer" báo "no OTP sent" **một lần** khi hai tiến trình nặng chạy chồng; chạy riêng 20/20 và các lần chạy đầy đủ sau đó đều xanh — **chưa xác định nguyên nhân gốc**, coi là nhạy với tải; (b) test Phase 22 `concurrent creates with one key` **lỗi sẵn có ở commit `a763c9c`** (tái hiện ở worktree HEAD, ~5/6 lần): test dựng `iso(H)` theo đồng hồ cho mỗi lời gọi nên 6 request "giống nhau" lệch 1 ms ⇒ 422 đúng; đã sửa **chỉ test** (dựng body một lần), không đổi mã sản phẩm, 6/6 xanh; (c) `queue-priority` lấy mẫu tuổi job 0 s ngay sau khi relay đăng batch — đổi sang lấy mẫu có giới hạn thời gian (5/5 xanh).

## 11. Phát hiện bảo mật

* Không nhận định giả: không `delivered`, không "đã gọi cấp cứu"; mẫu SOS ghi PUSO không tự gọi.
* Không oracle tài khoản: `linkedUserId` không hợp lệ cùng một lỗi; id của người khác → 404.
* Không PHI trong thông báo/audit/log/outbox; tọa độ không vào audit.
* Không mở quyền toàn cục: SOS không cấp grant, không mở dữ liệu sức khỏe.
* Adapter SMS `log` vẫn cấm ở staging/production (BD-26).

## 12. Sai khác và câu hỏi cho chủ dự án (BD-57)

`acknowledge` thêm vào hợp đồng; liên hệ-chỉ-liên-hệ có bản đọc giới hạn; cửa sổ đọc 24 giờ sau kết thúc; đếm ngược 3 s và không tự hủy; lưu giữ 180/30 ngày; thẻ y tế cho liên hệ không có grant hiện bị từ chối; chỉ chủ kết thúc SOS/xử lý cảnh báo.

## 13. Chặn production / chưa làm

Không SMS/push thật (người nhận chỉ thấy SOS khi mở ứng dụng — rủi ro an toàn thật); không báo liên hệ ngoài PUSO; không điều phối cấp cứu; quy tắc cảnh báo được duyệt lâm sàng; cảnh báo thiết bị (Phase 23 hoãn); `PUT /me/push-tokens/{token}`; cảnh báo vận hành hàng đợi; 17 phát hiện OS của image; văn bản đồng thuận pháp lý; CI GitHub chưa chạy.

## 14. Phạm vi Phase 25 (nguyên văn từ BACKEND_IMPLEMENTATION_PLAN)

* **Phạm vi:** `medications`, `records`, `files`. **Phụ thuộc:** 21.
* **Công việc:** thuốc + lịch + sinh dose events theo múi giờ; job đánh dấu missed; adherence; presigned upload; magic bytes; ClamAV; EXIF strip; presigned GET ngắn hạn.
* **Tests:** dose events qua đổi giờ/DST-free VN; adherence 14 ngày; tệp infected không tải được; URL hết hạn; IDOR.
* **Tiêu chí chấp nhận:** màn 66–68, 18–18b chạy với API. **Rủi ro:** ClamAV tốn RAM (~1 GB).

Phase 25 **chưa bắt đầu**; chờ review.

## 15. Dọn dẹp

Đã xóa mọi tệp `.scratch_*`; `PUSO_PHASE_22_REVIEW.zip` không được commit; không push.

---

## Phụ lục rà soát Phase 25 (thêm sau; nội dung báo cáo ở trên giữ nguyên như lúc viết)

> Phụ lục này **không sửa** các nhận định lịch sử ở trên; nó ghi lại kết quả rà soát lại của Phase 25.

**BD-57 — 10 quyết định MVP đã được chủ dự án duyệt, đối chiếu từng điểm với code và test** (bảng đầy đủ: `BACKEND_DECISIONS.md`, phụ lục BD-57): #1, #3, #9 đúng như báo cáo; #2, #4, #5, #10 đúng ở code nhưng **thiếu test riêng — đã thêm** (`emergency-sos.spec`, khối BD-57); **#6, #7, #8 sai khác so với quyết định đã duyệt và đã sửa**: cửa sổ đọc 24 giờ là hằng số ⇒ `EMERGENCY_READ_WINDOW_HOURS`; hạn lưu giữ 180/30 ngày là hằng số và job xóa **bật vô điều kiện** ⇒ cấu hình được và **tắt mặc định** (`PURGE_NOTIFICATIONS_ENABLED`, `PURGE_EMERGENCY_LOCATIONS_ENABLED`). Báo cáo gốc ở §trên mô tả hai job xóa như đang chạy; từ Phase 25 chúng không chạy cho tới khi operator bật có chủ đích.

**Mang sang:**
- Test thứ tự ưu tiên hàng đợi: bổ sung phép kiểm **tất định** (relay chạy tay, hàng đợi ghi lại) — thứ tự xuất bản là khẳng định chính xác, không phụ thuộc đồng hồ; bài đo độ trễ cũ giữ nguyên chỉ như phép đo.
- Sửa lỗi timestamp tất định của Phase 24 được giữ nguyên.
- **Lỗi OTP nhạy tải: không chắc chắn.** Từng thấy một test OTP thất bại khi máy tải nặng; chưa tái hiện và chưa xác định nguyên nhân gốc. Các lần chạy xanh sau đó **không** chứng minh đã sửa. Không thêm retry hay nới dung sai.
- `migrations.spec` afterAll `DROP DATABASE … FORCE` từng báo permission denied một lần (thoáng qua, chưa giải thích; chạy lại xanh).
- Hiệu năng/độ tin cậy: chuyển Phase 30. Cảnh báo vận hành hàng đợi chậm: chuyển Phase 31.
- Giới hạn SOS giữ nguyên: không SMS/push thật, `dispatchStatus` hằng `not_supported`, không điều phối cấp cứu.
