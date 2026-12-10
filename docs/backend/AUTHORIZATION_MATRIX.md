# AUTHORIZATION MATRIX (Phase 16)

> Mô hình: **kết hợp vai trò nền tảng + quyền sở hữu dữ liệu + grant theo phạm vi có thời hạn + đồng thuận theo mục đích** (không chỉ RBAC). Toàn bộ được thực thi ở backend (`access` module). Frontend `src/services/access/policy.ts` chỉ để hiển thị.

## 1. Khái niệm

| Khái niệm | Định nghĩa | Nguồn |
|---|---|---|
| **Principal** | Người gọi, lấy **duy nhất** từ access token đã xác minh: `{userId, sessionId, platformRole}` | `auth` |
| **Subject** | Chủ dữ liệu (người được đo / có hồ sơ) | Tham số `memberId` → resolve; hoặc suy ra từ tài nguyên (`alert.subject_user_id`) |
| **Owner** | Principal = Subject | — |
| **Relationship** | `care_relationships` active, viewer → subject, có nhãn quan hệ | `family` |
| **Grant** | `access_grants` active, chưa hết hạn: subject → grantee (user/provider), 1 scope, `read` hoặc `read_write` | `access` |
| **Consent** | `consent_records` mới nhất của **subject** cho mục đích liên quan (`family_sharing`, `provider_sharing`, `ai_analysis`, `emergency_location`, `device_data`) | `consent` |
| **Scope** | 10 phạm vi: `summary, vitals, insights, alerts, meds, appointments, records, sos, device, contact` (khớp `SCOPES` frontend) | hằng số |
| **Platform role** | `user` (MVP). `provider_staff`, `admin` để dành cho Hospital CRM/Admin Console — **không có quyền đọc dữ liệu sức khỏe mặc định**; mọi truy cập vẫn cần grant | `identity` |

`memberId` trong URL nhận UUID của subject hoặc bí danh `me`. Không có endpoint nào nhận `userId` của principal từ body/query.

## 2. Hàm quyết định

```text
decide(principal, subjectId, scope, action) :
  if principal.status != active                       → DENY(401/403 ACCOUNT_INACTIVE)
  if subjectId == principal.userId                    → ALLOW            # chủ dữ liệu
  rel   = activeRelationship(principal.userId, subjectId)   # chỉ áp dụng grantee_type=user
  grant = activeGrant(subjectId, principal.userId, scope)   # revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
  if rel is null and grant is null                    → DENY_NOT_FOUND (404 — không tiết lộ subject tồn tại)
  if grant is null                                    → DENY(403 PERMISSION_DENIED{memberId, scope})
  if not consentGranted(subjectId, 'family_sharing')  → DENY(403 PERMISSION_DENIED{memberId, scope})   # Phase 21: không nêu reason trong body; lý do nằm trong audit
  if action == write and grant.access_level != read_write → DENY(403 PERMISSION_DENIED{memberId, scope})   # Phase 21: reason chỉ trong audit
  → ALLOW (+ audit nếu là dữ liệu sức khỏe)
```

- **Mặc định từ chối** (subject lạ, scope lạ, grant hết hạn, đồng thuận bị rút).
- **403 vs 404:** có quan hệ nhưng thiếu scope → 403 `PERMISSION_DENIED` kèm `memberId` + `scope` (frontend `isAccessDenied` dựa vào `code` để hiện màn "Không có quyền" + nút xin quyền). Không có quan hệ → 404 (chống dò). Tài nguyên theo id (alert, record…) thuộc người không liên quan → 404.
- **Thu hồi ngay:** không cache quyết định trong MVP; mỗi request đọc grant từ DB (truy vấn qua partial index, < 1 ms). Khi bật cache sau này: khóa Redis TTL ≤ 30 s và xóa chủ động theo sự kiện `access.grant.revoked`.
- **Danh sách tổng hợp** (`GET /alerts`, `/appointments`, `/notifications`, `/family/members`, báo cáo gia đình): lọc **trong SQL** bằng `AccessQuery.visibleSubjects(principal, scope)` = `{principal} ∪ {subject | active grant(scope)}`; không lọc sau khi tải.
- **Chỉ subject cấp/thu hồi grant** cho dữ liệu của mình. Người giám hộ hợp pháp/ủy quyền thay (người cao tuổi không tự dùng app) **chưa được hỗ trợ** — cần quy định nghiệp vụ và pháp lý **[CẦN XÁC NHẬN]**.

## 3. Preset (DOCX X.4 — khớp `PRESETS` frontend)

| Preset | Scope được cấp |
|---|---|
| `full` — Toàn bộ | cả 10 |
| `summary` — Chỉ tóm tắt sức khỏe | summary, alerts, sos, contact, device |
| `alerts` — Chỉ cảnh báo | alerts, sos, contact |
| `emergency` — Chỉ khi khẩn cấp | sos, contact |
| `appointments` — Lịch khám | summary, appointments, meds, contact |

Áp preset = trong một giao dịch: thu hồi grant ngoài tập, tạo grant còn thiếu (`source='preset'`, `preset_id`), mức `read`. Mức `read_write` chỉ cấp từng scope thủ công **[CẦN XÁC NHẬN có cần không]**.

## 4. Ngữ nghĩa từng scope

| Scope | Đọc được | Ghi được (khi `read_write`) |
|---|---|---|
| `summary` | `status`/`statusLabel` của thành viên, việc chăm sóc (care tasks), tiến độ chương trình | tạo/hoàn thành care task |
| `vitals` | latest, series, baseline, số đo, thông số cơ thể trong health profile | thêm/sửa số nhập tay **[CẦN XÁC NHẬN]** |
| `insights` | insight AI, đánh giá nguy cơ; dùng dữ liệu subject trong trợ lý AI (cần thêm `vitals`) | — |
| `alerts` | cảnh báo + chi tiết; nhận thông báo cảnh báo | đổi trạng thái (đã xem/theo dõi/đã xử lý) **[CẦN XÁC NHẬN]** |
| `meds` | thuốc, lịch, dose events, tuân thủ | ghi nhận liều, thêm thuốc **[CẦN XÁC NHẬN]** |
| `appointments` | lịch hẹn, hướng dẫn sau khám | đặt/đổi/hủy lịch thay **[CẦN XÁC NHẬN]** |
| `records` | hồ sơ y tế + tệp, tiền sử/dị ứng trong health profile | tải tài liệu lên hồ sơ của subject **[CẦN XÁC NHẬN]** |
| `sos` | thẻ y tế; sự kiện SOS đang hoạt động; vị trí **chỉ khi** sự kiện `active` và subject có consent `emergency_location` | — |
| `device` | trạng thái thiết bị (pin, đồng bộ), `lastSyncMin` | — |
| `contact` | số điện thoại của subject | — |

## 5. Ma trận theo endpoint

Cột: **Chủ** = principal là subject • **Grantee(scope)** = có quan hệ + grant scope tương ứng mức `read` • **Grantee RW** = grant `read_write` • **Quan hệ, không scope** • **Người lạ** = không quan hệ, không grant • **Provider** = cơ sở y tế có grant (truy cập qua Hospital CRM — ngoài phạm vi, chỉ ghi để hoàn chỉnh) • **Ẩn danh** = không token.
Ký hiệu: ✅ cho phép • ❌403 `PERMISSION_DENIED` • ❌404 • 🔒 401 • — không áp dụng • ⚠️ cần xác nhận nghiệp vụ.

| Endpoint (rút gọn `/api/v1`) | Scope | Chủ | Grantee(scope) | Grantee RW | Quan hệ, không scope | Người lạ | Provider | Ẩn danh |
|---|---|---|---|---|---|---|---|---|
| `POST /auth/register, /auth/login, /auth/otp/*` (gồm `/auth/otp/login/start` — 19.1), `/auth/recovery/*` | — | — | — | — | — | — | — | ✅ (rate limit) |
| `POST /auth/refresh` | — | ✅ cookie | — | — | — | — | — | 🔒 nếu không cookie |
| `GET/PATCH /me`, `PUT /me/password`, `POST /auth/logout`, `/me/consents*`, `/me/access-log`, `/auth/sessions*` | — | ✅ | — | — | — | — | — | 🔒 |
| `GET/PUT /me/health-profile`, `GET/PUT /me/medical-history` (Phase 20) | — | ✅ chỉ của mình | — | — | — | — | — | 🔒 |
| `POST /me/deletion-request` (Phase 20) | — | ✅ + mật khẩu hiện tại | — | — | — | — | — | 🔒 |

> **Phase 20:** mọi endpoint `/me/*` lấy chủ thể từ access token đã xác minh; không có `memberId`/`userId` trong đường dẫn, query hay body (body `strict` → 422 nếu có). Không có endpoint `/members/{id}/...` nào được mở trước Phase 21 (404 trong test). Đồng thuận **không** thay thế phân quyền (BD-34).

> **Phase 19.1:** endpoint public được đánh dấu `@Public()` trong mã; mọi route khác mặc định cần access token (guard toàn cục). Test `test/integration/contract.spec.ts` kiểm tra tập `@Public` khớp đúng các operation `security: []` trong `openapi.yaml` (thêm route public mà không khai báo → fail). Access token của tài khoản không còn `active` hoặc của phiên đã thu hồi bị từ chối ngay ở request kế tiếp (BD-29). Chưa có endpoint nào đọc dữ liệu của người dùng khác — module phân quyền là Phase 21 (audit H-3).
| `GET /family/members` | summary/device/contact (redact) | ✅ (gồm chính mình) | ✅ trường theo scope | ✅ | ✅ chỉ tên + nhãn quan hệ, `status=restricted` | — (không xuất hiện) | — | 🔒 |
| `GET /family/members/{id}` | như trên | ✅ | ✅ | ✅ | ✅ (redacted) | ❌404 | — | 🔒 |
| `GET /members/{id}/access` | — | ✅ (tất cả true) | ✅ | ✅ | ✅ (tất cả false) | ❌404 | — | 🔒 |
| `GET /family/members/{id}/permissions` (grantee xem được chia sẻ gì) | — | — | ✅ chỉ đọc | ✅ | ✅ | ❌404 | — | 🔒 |
| `GET /me/grants`, `PUT /me/grants/users/{g}`, `POST …/preset`, `DELETE /me/grants/{id}` | — | ✅ (chỉ grant về dữ liệu của mình) | — | — | — | — | — | 🔒 |
| `POST /members/{id}/access-requests` | — | — | ✅ (no-op nếu đã có) | ✅ | ✅ | ❌404 | — | 🔒 |
| `POST /access-requests/{id}/approve\|decline` | — | ✅ (subject của request) | ❌404 | ❌404 | ❌404 | ❌404 | — | 🔒 |
| `GET/PUT /me/health-profile`, `PUT /me/medical-history` | — | ✅ | — | — | — | — | — | 🔒 |
| `GET /members/{id}/health-profile` | vitals (+records cho tiền sử/dị ứng) | ✅ | ✅ (redact theo records) | ✅ | ❌403 | ❌404 | ✅ theo grant | 🔒 |
| `GET /members/{id}/vitals/latest`, `/series`, `/baselines`, `/measurements` | vitals | ✅ | ✅ | ✅ | ❌403 | ❌404 | ✅ (có `metric_filter`) | 🔒 |
| `POST /members/{id}/measurements` | vitals (write) | ✅ | ❌403 ⚠️ | ✅ ⚠️ | ❌403 | ❌404 | ❌ | 🔒 |
| `PATCH/DELETE /measurements/{mid}` | vitals (write) | ✅ (số nhập tay) | ❌403 | ✅ chỉ bản ghi do chính mình tạo ⚠️ | ❌403 | ❌404 | ❌ | 🔒 |
| `POST /ingest/batches` | — | ✅ nếu là người đeo hoặc `assigned_by` của assignment hiệu lực | ❌ | ❌ | ❌ | ❌403 | ❌ | 🔒 |
| `GET /devices`, `POST /devices/pairings`, `PATCH/DELETE /devices/{id}…` | — | ✅ (thiết bị gán cho mình hoặc mình đã ghép) | — | — | — | ❌404 | — | 🔒 |
| `GET /devices/{id}/diagnostics` của người thân | device | ✅ | ✅ | ✅ | ❌403 | ❌404 | — | 🔒 |
| `GET /alerts`, `GET /alerts/{id}` | alerts | ✅ | ✅ | ✅ | lọc bỏ / ❌403 | lọc bỏ / ❌404 | ✅ theo grant | 🔒 |
| `PATCH /alerts/{id}` | alerts (write) | ✅ | ⚠️ (mock cho phép) | ✅ | ❌403 | ❌404 | ⚠️ | 🔒 |
| `POST /alerts/{id}/read` | alerts | ✅ | ✅ (trạng thái đọc của riêng mình) | ✅ | ❌403 | ❌404 | — | 🔒 |
| `POST /emergency/events…` | — | ✅ | ❌403 | ❌403 | ❌403 | ❌404 | ❌ | 🔒 |
| `GET /emergency/events/{id}` | sos | ✅ | ✅ khi `active`/vừa kết thúc ⚠️ | ✅ | ❌403 | ❌404 | ⚠️ đối tác cấp cứu | 🔒 |
| `GET /members/{id}/medical-card` | sos | ✅ | ✅ | ✅ | ❌403 | ❌404 | ⚠️ | 🔒 |
| `GET/PUT /me/emergency-contacts` | — | ✅ | — | — | — | — | — | 🔒 |
| `GET /notifications…` | theo `about_scope` | ✅ (thông báo của mình; ẩn mục về subject đã thu hồi scope) | — | — | — | — | — | 🔒 |
| `GET /providers*`, `/doctors*` | — | ✅ mọi user | ✅ | ✅ | ✅ | ✅ | — | 🔒 |
| `GET /appointments`, `GET /appointments/{id}`, `/follow-up` | appointments | ✅ | ✅ | ✅ | lọc bỏ / ❌403 | lọc bỏ / ❌404 | ✅ của cơ sở đó | 🔒 |
| `POST /appointments`, `PATCH`, `POST …/cancel` | appointments (write) | ✅ | ⚠️ (mock cho phép) | ✅ | ❌403 | ❌404 | — | 🔒 |
| `GET /members/{id}/medications`, `/dose-events`, `/medication-adherence` | meds | ✅ | ✅ | ✅ | ❌403 | ❌404 | ✅ theo grant | 🔒 |
| `POST /members/{id}/medications`, `PATCH /medications/{id}`, `PATCH /dose-events/{id}` | meds (write) | ✅ | ❌403 (BD-46; mock cho phép) | ✅ | ❌403 | ❌404 | ❌ | 🔒 |
| `GET /members/{id}/records`, `GET /records/{id}`, `GET /records/{id}/file` | records | ✅ | ✅ | ✅ | ❌403 | ❌404 | ✅ theo grant | 🔒 |
| `POST /members/{id}/records/uploads`, `POST /members/{id}/records` | records (write) | ✅ | ❌403 (BD-46) | ✅ | ❌403 | ❌404 | ❌ | 🔒 |
| `GET /reports/personal` | — | ✅ | — | — | — | — | — | 🔒 |
| `GET /reports/family` | mỗi section theo scope | ✅ (chỉ subject cho phép; ghi `excluded`) | — | — | — | — | — | 🔒 |
| `POST /reports/{id}/shares`, `DELETE /reports/shares/{id}` | — | ✅ người tạo báo cáo | — | — | — | — | — | 🔒 |
| `GET /reports/shared/{token}` (người nhận qua link) | — | — | — | — | — | ✅ nếu token hợp lệ, chưa hết hạn/thu hồi ⚠️ | ✅ | ⚠️ cần đăng nhập? |
| `GET /members/{id}/insights/latest`, `/risk-assessment*` | insights (+consent `ai_analysis` của subject) | ✅ | ✅ | ✅ | ❌403 | ❌404 | ⚠️ | 🔒 |
| `POST /ai/conversations/{id}/messages` | ngữ cảnh: vitals+insights cho mỗi subject được nhắc tới | ✅ | dữ liệu người thân chỉ khi có cả 2 scope; nếu không → trả lời từ chối, không lỗi | — | từ chối | từ chối | — | 🔒 |
| `GET /programs*`, `POST /programs/{id}/enrollments` | summary (xem tiến độ người thân) ⚠️ | ✅ | ✅ chỉ đọc tiến độ | ✅ ghi danh thay cần consent subject | ❌403 | ❌404 | ✅ bác sĩ phụ trách ⚠️ | 🔒 |
| `GET/POST /members/{id}/goals`, `POST /goals/{id}/check-ins` | summary ⚠️ | ✅ | ✅ đọc | ⚠️ | ❌403 | ❌404 | — | 🔒 |
| `GET /care-tasks`, `POST/PATCH/DELETE /care-tasks…`, `POST /members/{id}/nudges` | `care_requests` (Phase 35, BD-102): xem bảng riêng bên dưới — **không** còn dựa vào `summary` | — | — | — | ❌403 | ❌404 | — | 🔒 |
| `GET /me/data-requests`, `POST /data-requests/{id}/respond` | — | ✅ subject của yêu cầu | ❌404 | ❌404 | ❌404 | ❌404 | — | 🔒 |
| `GET /resources/{kind}/{id}/owner` | — | ✅ | ✅ (chỉ trả id chủ, không nội dung) | ✅ | ✅ | ❌404 | — | 🔒 |

### Khác biệt so với hành vi demo hiện tại (phải xử lý khi tích hợp)
1. **12c "Quyền chia sẻ" của Bố:** demo cho người con bật/tắt quyền thay Bố. Backend: chỉ Bố đổi; với người con, màn này **chỉ đọc** + "Gửi yêu cầu cấp quyền". Màn quản lý chia sẻ của chính chủ là 21a.
2. **21a/70 "Yêu cầu truy cập dữ liệu" của bệnh viện về Bố:** demo cho người con chấp nhận. Backend: chỉ subject (Bố) trả lời → `404` với người con.
3. Các thao tác ghi cho người thân (nhập số đo 71, thêm thuốc 67, đặt lịch 15d/15e, tải tài liệu 18b, đổi trạng thái cảnh báo 10) hiện cho phép khi có scope đọc. Backend mặc định **chỉ cho phép khi `read_write`** cho tới khi nghiệp vụ xác nhận (BD-11).

## 6. Quyền có thời hạn, khẩn cấp, cơ sở y tế

| Tình huống | Cơ chế |
|---|---|
| Quyền có thời hạn | `access_grants.expires_at`; kiểm tra trong truy vấn quyết định; UI hiện "Hết hạn sau N ngày" (21a đã có) |
| Thu hồi ngay | `DELETE /me/grants/{id}` → `revoked_at=now()` trong giao dịch → request kế tiếp của grantee nhận 403; sự kiện → thông báo grantee; frontend gọi `onPermissionChanged(qc)` khi nhận 403/thông báo |
| Bác sĩ / cơ sở y tế | `grantee_type='provider'` từ `provider_data_requests` được subject chấp nhận; `metric_filter` giới hạn chỉ số; mặc định 30 ngày (seed). Truy cập thực tế qua Hospital CRM — **ngoài phạm vi**; mọi đọc ghi audit với `actor_type='provider'` |
| Truy cập khẩn cấp | Chỉ qua scope `sos` đã được subject cấp trước. **"Break-glass" (truy cập không có grant trong cấp cứu) không có trong tài liệu nghiệp vụ → không thiết kế.** Nếu cần: phải có quy định pháp lý, phê duyệt, ghi audit đặc biệt và thông báo ngay cho subject |
| Đồng thuận bị rút | Rút `family_sharing` → mọi grant user tạm vô hiệu (không xóa); rút `provider_sharing` → grant provider vô hiệu; rút `ai_analysis` → insights/risk/AI context của subject ngừng |
| Gỡ quan hệ | Sự kiện `family.relationship.removed` → thu hồi mọi grant viewer←subject |
| Tài khoản bị khóa/xóa | Mọi phiên bị thu hồi; grant từ/tới tài khoản vô hiệu |

## 7. Family Permission Sequence

```mermaid
sequenceDiagram
  autonumber
  actor Con as Minh Anh (viewer)
  actor Bo as Bố (subject)
  participant API
  participant FAM as family
  participant ACC as access
  participant N as notifications
  participant AUD as audit
  Con->>API: POST /family/invitations {phone Bố, relationLabel "Bố"}
  API->>FAM: tạo invitation (token, hết hạn 7 ngày)
  FAM->>N: SMS/thông báo mời
  Bo->>API: POST /family/invitations/{id}/accept
  API->>FAM: tạo care_relationship (viewer=Con, subject=Bố)
  FAM-->>ACC: event family.relationship.activated
  Note over ACC: Chưa có grant nào — mặc định từ chối
  Bo->>API: POST /me/grants/users/{Con}/preset {preset:"summary"}
  API->>ACC: kiểm tra consent family_sharing của Bố · tạo 5 grant
  ACC->>AUD: access.grant.created ×5
  ACC->>N: báo Con "Bố đã chia sẻ…"
  Con->>API: GET /members/{Bố}/vitals/latest
  API->>ACC: decide(Con, Bố, vitals, read)
  ACC-->>API: DENY 403 {code:PERMISSION_DENIED, memberId, scope:"vitals"}
  API-->>Con: 403 → UI PermissionDenied + "Gửi yêu cầu"
  Con->>API: POST /members/{Bố}/access-requests {scope:"vitals"}
  API->>N: thông báo Bố
  Bo->>API: POST /access-requests/{id}/approve
  API->>ACC: tạo grant vitals (source=access_request)
  Con->>API: GET /members/{Bố}/vitals/latest
  API->>ACC: decide → ALLOW
  ACC->>AUD: health.vitals.read (actor=Con, subject=Bố)
  API-->>Con: 200 dữ liệu
  Bo->>API: DELETE /me/grants/{vitalsGrantId}
  API->>ACC: revoked_at=now()
  ACC->>N: báo Con "quyền đã thay đổi"
  Con->>API: GET /members/{Bố}/vitals/latest (request kế tiếp)
  API-->>Con: 403 PERMISSION_DENIED → client onPermissionChanged(qc): xóa cache, xóa chat AI
  Bo->>API: GET /me/access-log
  API-->>Bo: "Minh Anh đã xem chỉ số sinh tồn lúc …" (màn 21b)
```

## 8. Audit bắt buộc

| Hành động | `action` | Ghi khi |
|---|---|---|
| Đọc dữ liệu sức khỏe của subject khác | `health.<scope>.read` | mỗi request thành công (gộp: tối đa 1 bản ghi/actor/subject/scope/5 phút để tránh nổ log khi cuộn trang — vẫn đủ cho màn 21b) |
| Bị từ chối | `access.denied` | mỗi lần (phát hiện dò quyền) |
| Grant/revoke/preset/request/approve | `access.grant.*`, `access.request.*` | luôn |
| Đồng thuận | `consent.granted/withdrawn` | luôn (cùng `consent_records`) |
| Ghi/sửa/xóa số đo, thuốc, hồ sơ, lịch hẹn | `<module>.<entity>.<verb>` | luôn, không chứa giá trị |
| Đăng nhập, refresh reuse, thu hồi phiên | `auth.*` | luôn |
| Đổi trạng thái tài khoản (tạm ngưng/khôi phục/yêu cầu xóa) | `auth.account.status_changed` (actor `system`/`admin`/`user`) | luôn, cùng transaction với thu hồi phiên |
| Đổi mật khẩu sai mật khẩu hiện tại | `auth.password.change_failed` (actor `user`, outcome `denied`) | luôn |
| SOS | `emergency.*` | luôn |
| Cơ sở y tế đọc dữ liệu | `health.<scope>.read` (`actor_type=provider`) | luôn |

## 9. Kiểm thử bắt buộc
- Chuyển 23 ca của `src/tests/permissions.test.tsx` thành test API (Supertest) — cùng tên ca.
- Test sinh tự động từ bảng §5: với mỗi endpoint × mỗi cột → kỳ vọng mã trạng thái.
- IDOR: mọi endpoint `/{id}` với id của người lạ → 404; với id của người thân thiếu scope → 403.
- Thu hồi: đọc → thu hồi → đọc lại trong cùng giây → 403.
- Hết hạn: grant `expires_at` quá khứ → 403 mà không cần job.
- Rút đồng thuận `family_sharing` → mọi grantee 403.
- Danh sách tổng hợp không chứa bản ghi của subject thiếu scope (so sánh với truy vấn trực tiếp DB).

## Phase 21 — đã triển khai (ghi chú sai khác)
- Hàm quyết định ở trên được triển khai bởi `AccessPolicy` (`ACCESS_CONTROL.md` §3). Sai khác: **không có quan hệ active ⇒ 404 kể cả khi còn dòng grant** (grant không thay thế quan hệ); body 403 không có `reason` (BD-41); chủ thể `suspended`/`deletion_pending` ⇒ 404; người đọc không `active` ⇒ 401.
- Đã có test ma trận cho `GET /members/{id}/health-profile|medical-history` (self / có grant / thiếu scope / không quan hệ / grant hết hạn / đã thu hồi / đồng thuận rút / tài khoản bị khóa). Các endpoint dữ liệu của Phase 22+ phải thêm dòng vào `RESOURCES` và vào ma trận test.

## Phase 22 — dữ liệu sức khỏe (đã triển khai)

Tất cả đều đi qua `AccessPolicy.authorize` (một giao dịch với truy vấn dữ liệu; quyết định đọc PostgreSQL mỗi lần, không cache, không quyền trong JWT).

| Endpoint | resourceType | Scope | Chủ dữ liệu | Có quan hệ + grant `vitals` đúng hiệu lực + đồng thuận `family_sharing` | Có quan hệ, thiếu scope / hết hạn / thu hồi / rút đồng thuận | Người lạ / chủ thể không hoạt động | Provider |
|---|---|---|---|---|---|---|---|
| `GET …/vitals/latest` | `vitals_latest` | `vitals` | ✅ | ✅ (audit đọc) | 403 `PERMISSION_DENIED{memberId,scope}` + audit từ chối (1/5 phút) | 404 | ❌ chưa có đường định danh |
| `GET …/vitals/{metric}/series` | `vital_series` | `vitals` | ✅ | ✅ | 403 | 404 | ❌ |
| `GET …/baselines` | `baseline` | `vitals` | ✅ | ✅ | 403 | 404 | ❌ |
| `GET …/measurements` | `measurement` | `vitals` | ✅ | ✅ | 403 | 404 | ❌ |
| `POST …/measurements` | `measurement` (write) | `vitals` | ✅ (chỉ cho chính mình) | ❌ **403** (kể cả grant `read_write`, BD-46) | 403 | 404 | ❌ |
| `PATCH|DELETE /measurements/{id}` | `measurement` (write) | `vitals` | ✅ chỉ dòng `manual` của mình | ❌ 403 | 403 | 404 (không phân biệt "không tồn tại") | ❌ |
| `POST /ingest/batches` | `measurement` (write) | `vitals` | ✅ cho chính mình + consent `device_data` + chế độ fixture | không áp dụng (không có tham số chủ thể) | — | — | ❌ |

- Scope `vitals` **không** mở `records`/hồ sơ; scope `records` **không** mở `vitals` (test hai chiều). `read_write` chỉ ghi nhận mức, **không** mở thao tác ghi nào (`RESOURCES[*].granteeWrite=false`; unit test).
- Grant `provider` được lưu nhưng không được đánh giá (`effectiveAccess` bỏ qua): không có danh tính/đường chính sách cho cơ sở y tế (Phase 26+). Có test chèn trực tiếp một grant `provider` và xác nhận không mở được dữ liệu.
- Tài khoản `suspended`/`deletion_pending` của người đọc → 401; của chủ thể → 404 (BD-41). Rút đồng thuận `family_sharing` thu hồi grant cùng giao dịch; cấp lại không làm sống lại grant (BD-40).
- **Thu hồi khi truy vấn đang chạy:** quyết định lấy một lần ở đầu request trong cùng giao dịch READ COMMITTED; request đang chạy hoàn tất với trạng thái đó (mili-giây); mọi request bắt đầu sau commit thu hồi bị từ chối. Truy vấn đọc của health-data bị chặn bởi giới hạn khoảng/điểm nên không kéo dài.
- **Audit:** đọc chéo → `data.{resource}.read` (không giá trị); từ chối → `data.{resource}.denied` ghi **ngoài** giao dịch của request (không mất khi giao dịch rollback; có test); ghi dữ liệu → `health.measurement.created|updated|deleted`, `health.ingest.batch` (chỉ metric/số lượng, không giá trị); người dùng xem được trong `GET /me/access-log`.

## Phase 24 — cảnh báo, thông báo, SOS (đã triển khai)

Tài nguyên mới trong `RESOURCES` (đều `granteeWrite:false`, BD-46): `alert` (scope `alerts`), `sos_event` và `medical_card` (scope `sos`). Không có quyền nào trong JWT; không có "đường vòng khẩn cấp toàn cục": SOS **không** cấp grant, không mở dữ liệu sức khỏe nào.

| Hành động | Chủ dữ liệu | Có grant đúng scope | Chỉ là liên hệ khẩn cấp đã liên kết | Có quan hệ nhưng thiếu scope | Người lạ |
|---|---|---|---|---|---|
| Đọc cảnh báo (`alerts`) | ✅ | ✅ (đọc; kiểm lại mỗi lần) | ❌ | 403 `{scope:'alerts'}` | 404 |
| Đổi trạng thái cảnh báo | ✅ | ❌ 403 (kể cả `read_write`) | ❌ | ❌ | 404 |
| Đọc thông báo của mình | ✅ (chỉ của mình) | thấy thông báo "về người khác" khi **hiện** còn scope | thấy thông báo SOS khi còn là liên hệ | ẩn | — |
| Tạo / kích hoạt / hủy / kết thúc SOS, gửi vị trí | ✅ (tài khoản `active`) | ❌ 403 | ❌ | ❌ | 404 |
| Đọc sự kiện SOS (sau khi đã công bố; kết thúc ≤ 24 giờ) | ✅ (đầy đủ) | ✅ (có vị trí nếu còn đồng thuận) | ✅ giới hạn: **không vị trí**, không `detail`/`recipients` | 404 | 404 |
| Xác nhận đã biết (`acknowledge`) | ❌ | ✅ nếu đã được báo | ✅ nếu đã được báo | ❌ | 404 |
| Thẻ y tế | ✅ | ✅ `sos` (bệnh nền/dị ứng cần thêm `records`) | ❌ 403 | 403 | 404 |
| Danh sách liên hệ khẩn cấp | ✅ (của mình) | ❌ (chỉ thấy trong thẻ y tế) | ❌ | ❌ | ❌ |

- **Người nhận SOS = grant `sos` hiện hành ∪ liên hệ đã liên kết** (hai thứ khác nhau, BD-53). Quan hệ gia đình, grant scope khác, hay chỉ số điện thoại trong danh sách liên hệ **không** làm ai thành người nhận.
- Tài khoản `suspended`/`deletion_pending` không được thực hiện hành động nào và không phải người nhận; thu hồi grant, rút đồng thuận `family_sharing`, gỡ liên hệ có hiệu lực ở **lần đọc kế tiếp**.
- Từ chối có quan hệ ghi nhật ký bền (giới hạn tần suất, Phase 21); đọc dữ liệu của người khác (cảnh báo, sự kiện SOS, thẻ y tế) ghi vào nhật ký truy cập của chủ; **tọa độ và ghi chú tự do không vào audit**.
- Kiểm thử: `alerts.spec`, `emergency-sos.spec` (kịch bản A/B/C, thu hồi, đình chỉ, thay id, đọc/hủy/xác nhận trái phép), `notifications.spec`.

## Phase 25 — thuốc, hồ sơ y tế, tệp (đã triển khai)

| Hành động | Chủ dữ liệu | Grant đúng scope (`meds` / `records`), kể cả `read_write` | Liên hệ khẩn cấp đã liên kết, không grant | Có quan hệ nhưng thiếu scope / grant đã thu hồi / hết hạn / đồng thuận rút | Người lạ, id không tồn tại |
|---|---|---|---|---|---|
| Đọc thuốc, liều, tuân thủ (`meds`) | ✅ | ✅ (đọc; ghi nhật ký truy cập) | ❌ 403 | 403 `{scope:'meds'}` | 404 |
| Tạo/sửa/ngừng thuốc; ghi/hiệu chỉnh liều | ✅ (tài khoản `active`) | ❌ 403 (BD-46) | ❌ | ❌ 403 | 404 |
| Đọc danh sách/chi tiết hồ sơ (`records`) | ✅ | ✅ | ❌ 403 | 403 `{scope:'records'}` | 404 |
| Xin URL tải tệp (`GET /records/{id}/file`) | ✅ khi `clean` | ✅ khi `clean` (mỗi lần xin đều kiểm lại quyền) | ❌ | 403 | 404 (cùng phản hồi với id không tồn tại) |
| Xin URL tải lên; tạo hồ sơ từ tệp | ✅ | ❌ 403 (BD-46) | ❌ | ❌ 403 | 404 |
| Thuốc đang dùng trong thẻ y tế | ✅ | ✅ nếu có **`meds`** (chỉ `sos` ⇒ `[]` + `redacted:['meds']`) | ❌ (không đọc được thẻ) | — | 404 |

- Quyết định theo `AccessPolicy` (đọc PostgreSQL mỗi lần, mặc định từ chối). Với route theo id, server **nạp chủ sở hữu của hàng trước**, rồi `authorize`: người lạ nhận cùng 404 như id không tồn tại (không dò được tồn tại).
- Id **tệp** của người khác (`fileId` trong `POST /records`) ≡ không tồn tại (404): không "nhận nuôi" tệp của người khác. Một tệp chỉ gắn được vào **một** hồ sơ (đồng thời: 1×201 + n×409).
- Thu hồi grant/rút đồng thuận/đình chỉ có hiệu lực **ngay** cho lần xin URL sau; **URL đã cấp vẫn dùng được tới khi hết hạn (≤ 60 s)** — rủi ro còn lại ghi trong BD-59 và THREAT_MODEL.
- Nhật ký truy cập: đọc chéo người dùng, từ chối (bền), `file.upload.initiated`, `record.created`, `file.scan.completed`, `record.file.download_authorized`, `medication.created/updated`, `dose.recorded` — **không** chứa tên thuốc, liều, tiêu đề, tên tệp, khóa đối tượng hay URL.
- Kiểm thử: `medications.spec`, `records.spec`, `files-worker.spec` (kịch bản chủ / người đọc / không grant / sai scope / người lạ, thu hồi, rút đồng thuận, đình chỉ, thay id, cô lập tệp).

## Phase 26 — tài nguyên mới (chỉ chủ ghi — BD-46)
| Tài nguyên | Scope đọc của người thân | Ghi |
|---|---|---|
| `appointment`, `appointment_followup` | `appointments` | chỉ chủ |
| `goal`, `program_enrollment` | `summary` | chỉ chủ (đăng ký chương trình: chỉ chính người đó) |
| Báo cáo gia đình (từng mục) | scope của mục (`vitals`, `meds`, `appointments`, `records`, `summary`) | snapshot chỉ chủ; mỗi lần đọc lọc lại theo quyền hiện tại |
| Link báo cáo | không cần đăng nhập (token 256-bit) | chỉ chủ tạo/thu hồi; chỉ báo cáo `personal` |

## Phase 27 — tài nguyên mới
| Tài nguyên | Đọc | Ghi |
|---|---|---|
| `ai_assistant` (dùng dữ liệu làm ngữ cảnh) | chủ; người khác cần scope `insights` **và** `vitals`, cộng consent `ai_analysis` của subject (kiểm lại mỗi tin) | hội thoại thuộc người tạo; không ai khác đọc/xóa |
| `insight` | chủ; scope `insights` (+ `vitals`) | không có (template duyệt ngoài API) |

## Phase 28 — tài nguyên mới
| Tài nguyên | Scope | Ghi | Ghi chú |
|---|---|---|---|
| `risk_assessment` | `insights` (+ `vitals_latest` cho dữ liệu nền) | không (chỉ hệ thống ghi qua dịch vụ) | consent `ai_analysis` của chủ thể; đọc của người khác ghi audit `data.risk_assessment.read`; người lạ 404, thiếu scope 403 |

## Phase 37 — Báo cáo lối sống (đã triển khai, BD-104)
Không có scope/endpoint mới: mục `lifestyle` / `lifestyle_sensitive` của `GET /reports/personal|family` và `POST /reports` (chọn bằng `sections`). Quyền quyết định **từng (thành viên, mục) tại thời điểm đọc**.

| Nơi đọc | Chủ | Người thân `lifestyle` | Người thân `lifestyle_sensitive` | Không scope / người lạ | Liên kết (ẩn danh) |
|---|---|---|---|---|---|
| Báo cáo trực tiếp / snapshot — mục `lifestyle` | ✅ | ✅ (3 trụ cột không riêng tư) | ❌ (vào `excluded` nếu tự yêu cầu) | ❌ `excluded` / `memberIds` lạ ⇒ 422, snapshot người khác ⇒ 404 | ✅ chỉ khi chủ còn consent `lifestyle_self_report` |
| …— mục `lifestyle_sensitive` | ✅ | ❌ | ✅ (audit `data.lifestyle_sensitive_entry.read`) | ❌ | ❌ **không bao giờ**, không hé lộ có tồn tại |
| Snapshot đã tạo sau khi thu hồi scope | mục bị gỡ ngay ở lần đọc kế tiếp (`excluded`) | — | — | — | — |
| `POST /reports/{id}/shares` (snapshot có `lifestyle`) | ✅ nếu còn consent, nếu không 403 `CONSENT_REQUIRED` | ❌ (chỉ chủ báo cáo cá nhân) | ❌ | ❌ | — |

## Phase 36 — Mục tiêu và nhắc nhở lối sống (đã triển khai, BD-103)
Không có scope mới. Mục tiêu dùng đúng scope/tài nguyên của **trụ cột** (`lifestyle_entry` cho dinh dưỡng/vận động/giấc ngủ; `lifestyle_sensitive_entry` cho căng thẳng/chất có hại/xã hội), `granteeWrite=false`. Nhắc nhở là cấu hình của riêng chủ: không memberId, không tài nguyên chia sẻ.

| Endpoint | Chính chủ | Người thân có `lifestyle` | Người thân có `lifestyle_sensitive` | Quan hệ không scope / scope khác | Người lạ |
|---|---|---|---|---|---|
| `GET …/lifestyle/goals` (không `pillar`) | ✅ tất cả | ✅ chỉ mục tiêu **không nhạy cảm** (mục nhạy cảm vắng mặt, không đếm) | cần thêm `lifestyle` để thấy nhóm kia | ❌403 | ❌404 |
| `GET …/lifestyle/goals?pillar=stress\|substances\|social` | ✅ | ❌403 | ✅ (audit `data.lifestyle_sensitive_entry.read`) | ❌403 | ❌404 |
| `POST …/lifestyle/goals` (cần consent `lifestyle_self_report`) | ✅ | ❌403 | ❌403 | ❌403 | ❌404 |
| `PATCH /lifestyle/goals/{id}` | ✅ | ❌403/404 | ❌403/404 | ❌404 | ❌404 |
| `GET/POST /lifestyle/reminders`, `PATCH/DELETE /lifestyle/reminders/{id}` | ✅ chỉ của mình | không có đường truy cập | không có đường truy cập | — | id người khác ⇒ 404 |

Mục tiêu lối sống **không** nằm trong `GET /members/{id}/goals` (BD-68, scope `summary`), báo cáo, ngữ cảnh AI, thẻ khẩn cấp hay thông báo.

## Phase 35 — Yêu cầu chăm sóc và lời nhắc (đã triển khai, BD-102)
Tài nguyên `care_request` → scope `care_requests`, `granteeWrite=false`, không preset nào chứa, không scope đọc nào ngầm có. Quyền này là quyền **hỏi** chủ dữ liệu, không phải đọc hay ghi dữ liệu của họ. Thiếu grant **hoặc** thiếu đồng thuận `lifestyle_family_checkin` của chủ ⇒ cùng một 403; kiểm lại ở mỗi lần gọi/đọc.

| Endpoint | Chính chủ | Người thân có `care_requests` (+ đồng thuận của chủ) | Người thân chỉ có scope đọc (kể cả tất cả) | Người lạ |
|---|---|---|---|---|
| `POST /care-tasks`, `POST /members/{id}/nudges` | ❌422 (không tự nhờ mình) | ✅ (nudge ≤3/ngày/cặp ⇒ 429; trùng loại đang chờ ⇒ 409) | ❌403 (`scope=care_requests`) | ❌404 |
| `GET /care-tasks?role=received` | ✅ chỉ yêu cầu của người **còn** được phép hỏi | — | — | rỗng |
| `GET /care-tasks?role=sent` | rỗng | ✅ chỉ yêu cầu của mình, khi **còn** được phép | rỗng | rỗng |
| `PATCH /care-tasks/{id}` (`done`/`declined`) | ✅ chỉ chủ | ❌404 (kể cả người nhờ) | ❌404 | ❌404 |
| `DELETE /care-tasks/{id}` (rút lại) | ❌404 | ✅ chỉ người nhờ, khi còn `open` | ❌404 | ❌404 |
| Thông báo `care.*` | ✅ nhận khi người gửi còn được phép | ✅ nhận `care.task_answered` khi còn `care_requests` | — | — |

## Phase 34 — Lifestyle nhạy cảm (đã triển khai)
Tài nguyên `lifestyle_sensitive_entry` → scope `lifestyle_sensitive` (căng thẳng, chất có hại; Phase 35: **kết nối xã hội** `social`), `granteeWrite=false`, không preset nào chứa. `lifestyle` không mở các trụ cột này.

| Endpoint | Chính chủ | Người thân chỉ có `lifestyle` | Người thân có `lifestyle_sensitive` | Người lạ |
|---|---|---|---|---|
| `GET …/lifestyle/entries?pillar=stress\|substances`, `GET …/lifestyle/summary?pillar=stress\|substances` | ✅ | ❌403 | ✅ (audit `data.lifestyle_sensitive_entry.read`) | ❌404 |
| `GET …/lifestyle/overview`, `GET …/lifestyle/entries` (không pillar) | ✅ đủ 5 trụ cột | ✅ nhưng 2 trụ cột nhạy cảm **ẩn** (`not_available`, không đếm) | cần thêm `lifestyle` | ❌404 |
| `POST …/entries` (stress/substances), `PATCH\|DELETE /lifestyle/entries/{id}` | ✅ (consent `lifestyle_self_report`) | ❌403 | ❌403 | ❌404 |

## Phase 32 — Lifestyle (đã triển khai)
Tài nguyên `lifestyle_entry` → scope `lifestyle`; `granteeWrite=false` (BD-46/BD-96). `lifestyle` không nằm trong preset nào. Phase 33 (dinh dưỡng: bữa ăn, thói quen) dùng đúng các quy tắc này, không thêm quyền.

| Endpoint | Scope | Chính chủ | Người thân có `lifestyle` | Người thân có scope khác | Quan hệ không scope | Người lạ |
|---|---|---|---|---|---|---|
| `GET /members/{id}/lifestyle/{overview,summary,entries}` | lifestyle | ✅ | ✅ đọc (ghi audit `data.lifestyle_entry.read`) | ❌403 | ❌403 | ❌404 |
| `POST /members/{id}/lifestyle/entries` | — | ✅ cần consent `lifestyle_self_report` | ❌403 (kể cả `read_write`) | ❌403 | ❌403 | ❌404 |
| `PATCH|DELETE /lifestyle/entries/{id}` | — | ✅ | ❌403 | ❌403 | ❌403 | ❌404 |

## Phase 38 — Kiểm hợp nhất (không scope/endpoint mới)
Bảng Phase 32–37 ở trên được kiểm lại bằng **một** test (`phase38.spec.ts`): 7 tác nhân (vô danh, người lạ, có quan hệ không scope, `lifestyle`, `lifestyle_sensitive`, cả hai, đã thu hồi) × mọi route đọc/ghi/id/nhắc nhở/báo cáo. Kết quả chốt:
- Vô danh ⇒ 401. Người lạ ⇒ 404 cho thành viên; người có quan hệ nhưng thiếu scope ⇒ 403. Với route theo id: người lạ nhận **cùng** 404 cho id thật và id ngẫu nhiên; người có quan hệ không scope nhận 403 (thật) / 404 (ngẫu nhiên) — **giới hạn đã biết**, không lộ nội dung (BD-10).
- Tổng quan không lọc của người chỉ có `lifestyle`: trụ cột riêng tư là `not_available`, không số đếm/ngày/nguồn; không đường nào khác (danh sách, mục tiêu, báo cáo, thông báo, nudge) chứa nội dung nhạy cảm.
- Chỉ chủ ghi/sửa/xóa ghi nhận, mục tiêu, nhắc nhở (route nhắc nhở luôn 404 cho người khác). Thu hồi scope/đồng ý có hiệu lực ở lần đọc kế tiếp, kể cả snapshot và liên kết.
