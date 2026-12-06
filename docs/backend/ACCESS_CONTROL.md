# ACCESS_CONTROL — Kiến trúc kiểm soát truy cập (Phase 21)

Tài liệu này mô tả **những gì đã được triển khai** ở Phase 21 (module `backend/src/modules/access`). Thiết kế nguồn: `AUTHORIZATION_MATRIX.md` (ma trận quyền), `DATABASE_DESIGN.md` §3.2–3.3. Chỗ nào khác thiết kế thì nêu rõ ở mục 9 và trong `BACKEND_DECISIONS.md` (BD-37 … BD-43).

## 1. Nguyên tắc

1. **Mặc định từ chối.** Hành động, tài nguyên, scope hay tổ hợp không biết đều bị từ chối.
2. **Quan hệ không phải là quyền.** Chấp nhận lời mời tạo quan hệ nhưng **không cấp scope nào**; chủ dữ liệu phải chia sẻ rõ ràng.
3. **Đồng thuận không phải là quyền.** Đồng thuận `family_sharing` chỉ là điều kiện cần; không có grant thì không có quyền.
4. **Grant không vượt được đồng thuận hay trạng thái tài khoản.** Đồng thuận bị rút, hết hạn, tài khoản bị tạm ngưng/đang xóa → từ chối, dù grant còn nguyên.
5. **PostgreSQL là nguồn sự thật.** Mọi quyết định đọc từ DB ở **mỗi** lần gọi; không cache quyết định; không có quyền nào trong JWT; Redis mất dữ liệu không đổi kết quả.
6. **Cấp quyền chỉ do chủ dữ liệu.** Bảng bắt buộc `granted_by = subject_user_id`. Người nhận quyền không thể cấp tiếp, không thể mở rộng, không thể thu hồi grant của người khác.
7. **Không lộ sự tồn tại.** Người lạ, người không tồn tại và chủ thể bị khóa đều nhận **404 giống hệt**; chỉ người *đã có quan hệ* mới nhận 403 `PERMISSION_DENIED{memberId, scope}`.

## 2. Thành phần

| Thành phần | Tệp | Vai trò |
|---|---|---|
| `AccessPolicy` (PDP) | `access/policy.ts` | `decide()` (thuần, không ghi), `authorize()` (quyết định + audit + ném lỗi an toàn), `effectiveAccess()` (truy vấn tập hợp một câu cho danh sách), `auditRead()` |
| Danh mục scope/preset/tài nguyên | `access/scopes.ts` | 10 scope, 5 preset (đóng băng), `RESOURCES` (tài nguyên → scope) |
| `GrantsService` | `access/grants.service.ts` | PUT/preset/DELETE grant, khóa tư vấn theo chủ thể, hook rút đồng thuận |
| `FamilyService` | `access/family.service.ts` | lời mời, chấp nhận/từ chối/hủy, danh sách thành viên, gỡ quan hệ |
| `AccessRequestsService` | `access/access-requests.service.ts` | xin thêm quyền, duyệt/từ chối/hủy, tóm tắt quyền |
| `DataRequestsService` | `access/data-requests.service.ts` | yêu cầu dữ liệu từ cơ sở y tế (loại B) |
| `ConsentWithdrawalHooks` | `common/consent/withdrawal-hooks.ts` | consent báo cho access khi rút đồng thuận, **trong cùng giao dịch**, không import ngược module |
| PEP đọc thành viên | `health-profile/health-profile.controller.ts` (`MemberReadsController`) → `HealthProfileService.readMember` | `GET /members/{id}/health-profile`, `/medical-history` |

## 3. Luồng quyết định

```
request ─► AuthGuard (token hợp lệ, phiên chưa thu hồi) ─► Principal{userId}   ← danh tính DUY NHẤT
        ─► Controller: tham số memberId (`me` → principal; UUID chỉ là MỤC TIÊU)
        ─► Service: BEGIN
              AccessPolicy.authorize({actor, subject, action, resourceType})
                 1 action ∈ {read, write}?             không → DENY unknown_action      (404)
                 2 resourceType ∈ RESOURCES?           không → DENY unknown_resource    (404)
                 3 actor.status = active?              không → DENY actor_inactive      (401)
                 4 actor = subject?                    có   → ALLOW (self)
                 5 một truy vấn: quan hệ active ∧ subject active ∧ grant hiệu lực
                   (revoked_at IS NULL ∧ granted_at ≤ now ∧ (expires_at IS NULL ∨ > now))
                   ∧ đồng thuận family_sharing hiện hành của SUBJECT
                      không có quan hệ        → DENY no_relationship  (404)
                      có quan hệ, thiếu scope → DENY no_grant         (403 PERMISSION_DENIED)
                      write mà chỉ có read    → DENY insufficient_level (403)
                      còn lại                 → ALLOW (grant)
              ── chỉ khi ALLOW mới đọc dữ liệu của subject (cùng giao dịch)
              ── ghi audit data.<tài nguyên>.read (actor, subject, scope, tham chiếu grant)
           COMMIT
```

Trong PEP, câu truy vấn lấy dữ liệu **không bao giờ chạy** trước `authorize`. Test đơn vị (`test/unit/access.spec.ts`) kiểm tra thứ tự này trong mã nguồn và rằng controller route `members/:memberId` không truy cập DB trực tiếp.

**Danh sách** (`GET /family/members`) không lọc ở tầng ứng dụng: `effectiveAccess()` là **một** truy vấn JOIN (quan hệ ⨝ users ⨝ grants hiệu lực ⨝ đồng thuận mới nhất), số truy vấn không đổi theo số thành viên (đo ở `PHASE_21_REPORT` §Hiệu năng).

## 4. Vòng đời

### 4.1 Lời mời / quan hệ
```
pending ──accept (người được mời, số ĐT đã xác thực)──► accepted ──► care_relationships(active)
   │ ──decline (người được mời)──► declined
   │ ──cancel  (người mời)───────► cancelled
   └─ quá expires_at (7 ngày) ───► expired (đánh dấu lười khi chạm tới; hiển thị `expired` ngay)
care_relationships: active ──DELETE (một trong hai bên)──► removed (không bao giờ quay lại)
```
* `direction = i_care_for_them` → **người mời là viewer**, người được mời là subject; `they_care_for_me` → ngược lại.
* Không tự mời mình (422); không trùng (một lời mời `pending` mỗi cặp (người mời, số) — gửi lại trả **cùng** lời mời; đã có quan hệ → 409); trần 20 lời mời đang chờ (`LIMIT_REACHED`); 10 lời mời/ngày/người (429).
* `POST /family/invitations` luôn trả **202 cùng một dạng** dù số có tài khoản hay không (không dò tài khoản); `counterpartName` của lời mời *đã gửi* luôn `null`.
* Chấp nhận: người gọi phải là **chủ số điện thoại đã xác thực** trùng số được mời; người khác → 404. Không có token trong lời mời (BD-38).
* Gỡ quan hệ, **một giao dịch**: hủy yêu cầu quyền đang chờ → khóa grant của subject → đánh dấu `removed` → thu hồi grant (`relationship_removed`) → audit.

### 4.2 Grant
* Một dòng cho mỗi (subject, grantee, scope); `grant_set_id` nhóm các dòng của một thao tác và là `Grant.id` của API.
* `PUT /me/grants/users/{id}` **thay thế**: các dòng đang hoạt động của cặp bị đánh dấu `replaced`, tạo bộ mới. `preset` được **bung thành scope tường minh tại thời điểm áp dụng** (snapshot, BD-39); dòng chỉ ghi `preset_id` để hiển thị.
* Điều kiện tạo: người gọi đang `active`; grantee có quan hệ **active** với người gọi (là viewer), grantee `active`; subject có đồng thuận `family_sharing` hiện hành (nếu không → 403 `CONSENT_REQUIRED`); `expiresAt` ở tương lai và ≤ 10 năm; scope ∈ 10 scope, không trùng, không wildcard.
* Dòng grant chỉ **thêm và thu hồi**: trigger chặn sửa mọi cột trừ bộ `revoked_*`, chặn sửa dòng đã thu hồi, chặn DELETE trực tiếp (xóa người dùng kéo theo xóa grant qua FK — mục 8).
* `level`: `read` (mặc định) hoặc `read_write`. Phase 21 **không có thao tác ghi nào dùng đến nó**; policy vẫn đánh giá đúng (test ở mức policy). Duyệt yêu cầu quyền **luôn chỉ ở mức `read`**.
* Thu hồi: `DELETE /me/grants/{setId}` hiệu lực ở request kế tiếp; lặp lại → 404.

### 4.3 Yêu cầu quyền (access request)
```
pending ──approve (subject)──► approved (+ tạo grant read cho phần ĐƯỢC DUYỆT)
   │ ──decline (subject)─────► declined
   │ ──cancel (người xin)────► cancelled   │ ──gỡ quan hệ──► cancelled
   └─ quá 30 ngày ───────────► expired
```
* Chỉ viewer có quan hệ active mới xin được (người lạ/chính mình/không tồn tại → 404). Một yêu cầu `pending` mỗi cặp (409). Xin những scope đã có đủ → 409. 10 yêu cầu/ngày (429).
* Duyệt: scope duyệt ⊆ scope xin (nếu không 422); chỉ tạo dòng cho scope **chưa** hiệu lực; cần đồng thuận `family_sharing` (thiếu → 403, yêu cầu vẫn `pending`); hạn dùng tùy chọn. Hai việc đồng thời (duyệt ∥ từ chối ∥ hủy) được tuần tự hóa bởi khóa hàng `FOR UPDATE`: **đúng một** thắng, còn lại 409. Lặp lại duyệt → 409.
* Metadata audit chỉ gồm id và danh sách scope — **không** có nội dung `message`.

### 4.4 Yêu cầu dữ liệu từ cơ sở y tế (`provider_data_requests`)
Ý nghĩa đã duyệt (DATABASE_DESIGN §3.2 "Loại B"): cơ sở y tế xin chủ dữ liệu cho xem các hạng mục trong `window_days`. **Không** phải xuất dữ liệu, sửa dữ liệu hay xóa dữ liệu.

| Đã làm | **Chưa** làm (không giả lập) |
|---|---|
| ghi nhận, liệt kê, trả lời (đồng ý/một phần/từ chối); đồng ý tạo grant loại `provider` đúng scope + hạn (≤ `window_days`), giữ `metric_filter`; cần đồng thuận `provider_sharing`; rút `provider_sharing` thu hồi các grant đó | **không có API tạo yêu cầu** (chỉ seed/admin; CRM bệnh viện ngoài phạm vi); **không có người dùng cơ sở y tế và không có endpoint đọc** nên không có dữ liệu nào được gửi đi; `provider_id` chưa có FK (Phase 26); không có hạn pháp lý nào được bịa |

Trạng thái trả về: `pending | approved | partially_approved | declined | expired`. Hết `expires_at` mà chưa trả lời → hiển thị `expired`, trả lời → 410. Không có trạng thái "fulfilled/delivered".

## 5. Đồng thuận và hiệu lực tức thời

| Sự kiện | Hiệu lực |
|---|---|
| Rút `family_sharing` | Quyết định kế tiếp: từ chối (đọc đồng thuận mới nhất). Cùng giao dịch: mọi grant `user` của người đó bị thu hồi (`consent_withdrawn`) → **cấp lại đồng thuận không làm sống lại** grant cũ |
| Rút `provider_sharing` | tương tự cho grant `provider` |
| Đồng thuận hết hạn (`expires_at`) | từ chối (cùng quy tắc `ConsentService.isCurrent`) |
| Chủ thể `suspended`/`deletion_pending` | từ chối (404); grant **không bị xóa**; hoạt động lại → truy cập trở lại |
| Người đọc `suspended`/`deletion_pending` | 401 dù token còn hạn |
| Gỡ quan hệ | grant thu hồi + yêu cầu hủy trong cùng giao dịch |
| Hết hạn grant | từ chối ngay tại `expires_at` (so với đồng hồ DB-app tại lần gọi) |

**Đang xử lý (in-flight):** quyết định và đọc dữ liệu nằm trong **một** giao dịch `READ COMMITTED`. Một thu hồi commit *sau* khi quyết định đã cho phép, nhưng *trước* khi response được gửi, không ảnh hưởng request đó (cửa sổ cỡ mili-giây của một request). Mọi request **bắt đầu sau commit** đều bị từ chối — đã kiểm thử (12 request song song sau thu hồi, Redis flush hai chiều).

**Khóa:** `grants:{subjectId}` (khóa tư vấn) tuần tự hóa mọi đường tạo/thu hồi grant của một chủ thể (PUT, preset, duyệt yêu cầu, duyệt yêu cầu dữ liệu, gỡ quan hệ, rút đồng thuận). Thứ tự khóa thống nhất: khóa hàng/đồng thuận → `grants:` cuối cùng — nên không có chu trình chờ. Test "rút đồng thuận ∥ tạo grant" lặp 6 lần xác nhận không còn grant hoạt động nào sau khi rút.

**Nhiều instance / Redis:** không có trạng thái quyền trong bộ nhớ hay Redis; mọi instance cùng đọc PostgreSQL. Redis chỉ dùng cho giới hạn tần suất và giảm khuếch đại audit từ chối (mất → ghi lại thay vì bỏ qua; xem mục 7).

## 6. Dữ liệu

Migration `20261206000100_access_family` (+ `…000200_grants_cascade_erasure`): `care_relationships`, `family_invitations`, `access_grants`, `access_requests`, `provider_data_requests`, `provider_data_request_items`. Ràng buộc quan trọng:

* `care_relationships`: CHECK viewer ≠ subject; duy nhất một `active` mỗi cặp; `role ∈ {family, caregiver, emergency_contact}` (**không có** vai trò giám hộ); `removed` là trạng thái cuối (trigger).
* `family_invitations`: số E.164, duy nhất một `pending` mỗi (người mời, số); trạng thái cuối bất biến.
* `access_grants`: CHECK grantee đúng loại, grantee ≠ subject, **`granted_by = subject`**, `expires_at > granted_at`, `revoked_at` ⇔ `revoke_reason`; duy nhất dòng hoạt động mỗi (subject, grantee, scope); trigger chỉ-thêm-và-thu-hồi.
* `access_requests`: scope ⊆ 10 scope, một `pending` mỗi cặp, trạng thái cuối bất biến.
* `provider_data_requests`: `responded_by` (nếu có) = subject; trạng thái cuối bất biến.
* `puso_app`: `SELECT, INSERT, UPDATE` trên cả 6 bảng, **không DELETE/TRUNCATE** (đã kiểm thử qua `has_table_privilege`).
* Chỉ mục: `access_grants_by_grantee_idx (grantee, subject) WHERE revoked_at IS NULL` phục vụ truy vấn chính; `care_relationships_active_idx`; EXPLAIN ở báo cáo xác nhận dùng chỉ mục.

## 7. Audit

| Sự kiện | Ghi khi | Nội dung (không có giá trị sức khỏe/mật khẩu/token/số ĐT) |
|---|---|---|
| `data.<tài nguyên>.read` (allowed) | mỗi lần đọc dữ liệu của **người khác** | actor, subject, `scope`, tham chiếu grant set, request id, ip băm |
| `data.<tài nguyên>.denied` (denied) | chỉ khi người đọc **có quan hệ** với subject | actor, subject, `scope`, `reason`; **tối đa 1 bản ghi / 5 phút / (actor, subject, scope)** |
| `family.*`, `access.*` | mọi thay đổi quan hệ/grant/yêu cầu | id, hướng, số lượng, danh sách scope — không có `message` |

Từ chối do **người lạ** (404) **không** ghi audit (tránh khuếch đại log và tránh người lạ ghi vào nhật ký của người khác); chúng vẫn nằm trong log HTTP có request id. Giảm khuếch đại dùng Redis; Redis mất → vẫn ghi (bị chặn bởi giới hạn tần suất người dùng), không bao giờ bỏ qua âm thầm. `/me/access-log` hiển thị `data.*` của chính chủ — gồm cả `denied` — với trường cố định.

## 8. Giới hạn đã biết

* **Xóa người dùng** kéo theo xóa grant qua FK (cho phép nhờ `pg_trigger_depth() > 1`); xóa trực tiếp vẫn bị chặn. Quy trình xóa thật chưa tồn tại (BD-33).
* `consent_records` chặn cả xóa theo FK (Phase 20): xóa người dùng **đã có đồng thuận** sẽ thất bại cho tới khi phase xóa thiết kế cách xử lý — ghi nhận ở báo cáo.
* Quyết định chỉ nằm trong một request; không có cache nên mỗi lần đọc tốn 1–2 truy vấn (đo ở báo cáo). Nếu sau này cần cache, phải có cơ chế vô hiệu hóa được ghi lại ở BD mới.
* Grantee loại `provider` được lưu nhưng **không được đánh giá** — chưa có chủ thể cơ sở y tế.
* Chưa có thao tác ghi thay người thân (BD-11), chưa có `care-tasks`/nudge, chưa có `GET /me/provider-connections` và `GET /resources/{kind}/{id}/owner`.

## 9. Khác biệt so với thiết kế

| Thiết kế | Phase 21 | Lý do |
|---|---|---|
| Lời mời có token + SMS | Không token; người được mời phải là chủ số đã xác thực | Chưa có kênh SMS (pipeline SMS niêm phong chỉ dành cho OTP); BD-38 |
| `InvitationAccept {token}` | Bỏ body | như trên |
| Thêm `DELETE /family/invitations/{id}` và `POST /access-requests/{id}/cancel` | Có | Vòng đời yêu cầu "hủy" phải thực hiện được |
| 403 do rút đồng thuận kèm `reason: consent_withdrawn` | 403 giống hệt thiếu scope | Không lộ trạng thái đồng thuận của chủ thể cho người xem |
| `AccessRequest.status` 4 giá trị | thêm `expired` | Yêu cầu hết hạn là trạng thái thật |
| `DataRequest` | thêm `windowDays` | Chủ dữ liệu cần biết cửa sổ xem |
| Hạn `expires_at` các yêu cầu | lời mời 7 ngày, yêu cầu quyền 30 ngày | tham số phát triển, không phải hạn pháp lý |
