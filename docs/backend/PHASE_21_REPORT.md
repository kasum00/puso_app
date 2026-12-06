# PHASE 21 REPORT — Access Control, Family Relationships and Data Sharing

**Ngày:** 2026-12-06 • **Nền:** HEAD `9c5d4f7` (Phase 20) • **Frontend:** giữ nguyên RC `ee7f3eb` (không sửa) • **Trạng thái:** 🟡 xong cục bộ; CI GitHub **chưa chạy** (chưa push, không tuyên bố CI đã qua).

Mọi số liệu dưới đây là kết quả chạy thật trên máy dev (PostgreSQL 16 + Redis trong Docker Compose). Test dùng dữ liệu tổng hợp. Không có văn bản pháp lý nào được tạo; văn bản đồng thuận vẫn là bản nháp version 0.

## 1. Tóm tắt điều hành

* Triển khai PDP tập trung `AccessPolicy` (mặc định từ chối), quan hệ gia đình (mời/chấp nhận/từ chối/hủy/gỡ), grant theo scope với preset snapshot, yêu cầu quyền, yêu cầu dữ liệu từ cơ sở y tế (chỉ phần trả lời), đọc dữ liệu thành viên (`/members/{id}/health-profile`, `/members/{id}/medical-history`) có kiểm quyền theo scope, và audit chiều đọc chéo.
* 23 operation mới có `x-implemented` và đã có trao đổi 2xx được kiểm chứng hợp đồng (tổng 49 operation implemented).
* Đóng 4 nợ từ yêu cầu §3: email chưa xác minh (BD-37), sổ đăng ký lỗ hổng cho 17 phát hiện Trivy (§9), test thời gian không còn phụ thuộc độ trễ (§10), xóa tài khoản không có Idempotency-Key (§11).
* 3 migration tiến mới; không sửa migration đã commit (`db:immutable` xanh).
* **Chưa sẵn sàng production.** Chặn: 17 phát hiện HIGH/CRITICAL của OS Debian trong image (chưa có bản vá; §9), văn bản đồng thuận pháp lý, quy trình xóa tài khoản, CI từ xa, nhà cung cấp SMS/email.

## 2. Ma trận truy vết yêu cầu → triển khai

| # | Yêu cầu | Triển khai | Bằng chứng |
|---|---|---|---|
| 3.1 | Email chưa xác minh không tin cậy | `20261206000000_email_not_identifier`; `parseLogin` loại email; `emailVerified=false` | `auth.spec` (unit+int), `identity.spec`, `migrations.spec` |
| 3.2 | Sổ lỗ hổng 17 HIGH/CRITICAL | §9 (10 cột); Dockerfile hai stage nâng cấp OS, bỏ npm/npx/corepack, bỏ setuid/setgid | Trivy hai image, có và không `--ignore-unfixed` |
| 3.3 | Test thời gian | min-based + test cấu trúc đếm số lần `PasswordHasher.verify/hash` | `auth.spec` int “structural (deterministic)” |
| 3.4 | Xóa không Idempotency-Key | Không dùng kho idempotency; khóa tư vấn + ràng buộc duy nhất | `identity.spec` “duplicate and concurrent requests” |
| PDP | `AccessPolicy`, DENY mặc định, quyết định có cấu trúc | `access/policy.ts` | `access.spec` (unit), `access-grants.spec` |
| PEP | Kiểm quyền trước truy xuất, ràng buộc trong truy vấn, không IDOR/BOLA | `HealthProfileService.readMember`, `effectiveAccess` (SQL tập hợp) | unit “authorize BEFORE read”; integration IDOR |
| Quan hệ | mời/yêu cầu/chấp nhận/từ chối/hủy/gỡ/liệt kê; không tự quan hệ; không trùng; không giám hộ | `family.service.ts`, CHECK + chỉ mục duy nhất từng phần | `access-flow.spec` |
| Grant | chỉ chủ dữ liệu; không ủy quyền; read ≠ write; scope lạ bị từ chối; không wildcard | `grants.service.ts`, CHECK `granted_by=subject`, trigger | `access-grants.spec` (24) |
| Preset | bung thành scope, snapshot | `scopes.ts` (đóng băng), policy không import `PRESETS` | unit + integration |
| Yêu cầu quyền | không truy cập trước duyệt; duyệt ≤ xin; chống phát lại/trùng/đua | `access-requests.service.ts`, `FOR UPDATE` | `access-flow.spec` |
| Yêu cầu dữ liệu | không nhầm xuất/sửa/xóa; không bịa hạn; không báo đã giao | `data-requests.service.ts` (BD-43) | `access-flow.spec` |
| Đồng thuận | rút ảnh hưởng quyết định; không đồng ý chung; giữ bằng chứng | hook `ConsentWithdrawalHooks` (BD-40) | test “rút ∥ PUT” lặp 6 lần |
| Thu hồi/đồng thời | hiệu lực sau commit; in-flight; PostgreSQL là nguồn sự thật; fail-closed; Redis mất | một giao dịch quyết định+đọc; khóa tư vấn; không cache | flush Redis hai chiều, 12 request song song |
| Đọc thành viên | 2 endpoint, mức scope | `MemberReadsController` (`vitals`, `records`) | integration ma trận |
| Audit | actor/subject/action/scope/outcome/correlation/grant ref; không giá trị sức khỏe; chặn khuếch đại | `AuditService.scope`, `DENIAL_AUDIT` | kiểm tra khóa cấm, đếm bản ghi |
| Cơ sở dữ liệu | migration tiến, không sửa cũ, test trống/nâng cấp/bất biến/drift/backup-restore/quyền role | 3 migration | `migrations.spec` (6) |
| OpenAPI | spec + zod; mỗi op có 2xx; negative contract; giữ RFC 9457 | `openapi:sync`, `ACCESS_REQUEST_BODIES` | cổng phủ hợp đồng của teardown |
| Frontend | không sửa; cập nhật mapping; ghi chênh năm sinh | `FRONTEND_API_MAPPING.md` §3.3 | `git diff --stat src/` rỗng |
| Hiệu năng | đo trên dữ liệu tổng hợp; không tuyên bố scale | §12 | `access-perf.spec` |

## 3. Module và operation

Module `backend/src/modules/access` (+ `common/consent/withdrawal-hooks.ts`, đọc thành viên ở `health-profile`). Kiến trúc chi tiết: [`ACCESS_CONTROL.md`](ACCESS_CONTROL.md).

**Operation mới (23):** `GET /family/members`, `GET|DELETE /family/members/{memberId}`, `GET /family/members/{memberId}/permissions`, `POST|GET /family/invitations`, `POST /family/invitations/{id}/accept|decline`, `DELETE /family/invitations/{id}`, `GET /members/{memberId}/access`, `GET /members/{memberId}/health-profile`, `GET /members/{memberId}/medical-history`, `GET /me/grants`, `PUT /me/grants/users/{granteeUserId}`, `POST …/preset`, `DELETE /me/grants/{grantId}`, `POST /members/{memberId}/access-requests`, `GET /access-requests`, `POST /access-requests/{id}/approve|decline|cancel`, `GET /me/data-requests`, `POST /data-requests/{id}/respond`.

**Thay đổi:** `Me.emailVerified` (hằng `false`), `PATCH /me` bỏ 409; `InvitationAccept` bị xóa (BD-38); `AccessRequest.status` thêm `expired`; `DataRequest.windowDays`; `Problem.purpose`.

**Migration:** `20261206000000_email_not_identifier` (bỏ `users_email_key`), `20261206000100_access_family` (6 bảng, chỉ mục từng phần, CHECK, trigger, quyền role), `20261206000200_grants_cascade_erasure` (cho phép xóa grant khi là hệ quả xóa người dùng).

## 4. Kiến trúc AccessPolicy và luồng quyết định
Xem `ACCESS_CONTROL.md` §3. Tóm tắt thứ tự: action/resource biết → người đọc `active` → tự truy cập → một truy vấn (quan hệ ∧ chủ thể active ∧ grant hiệu lực ∧ đồng thuận hiện hành) → ALLOW/DENY có `reason` nội bộ. Body 403 chỉ có `memberId` + `scope`.

## 5. Vòng đời
Lời mời/quan hệ, grant, yêu cầu quyền, yêu cầu dữ liệu: `ACCESS_CONTROL.md` §4. Quy tắc cốt lõi: chấp nhận ≠ cấp quyền; grant chỉ thêm-và-thu-hồi; `removed`/trạng thái cuối bất biến bằng trigger.

## 6. Tích hợp đồng thuận
Rút `family_sharing`/`provider_sharing` → thu hồi cùng giao dịch + quyết định còn kiểm đồng thuận mỗi lần; cấp lại không làm sống lại grant (BD-40). Cần đồng thuận để **tạo** grant (403 `CONSENT_REQUIRED`). Không có “đồng ý chung”.

## 7. Bảo đảm thu hồi
| Tình huống | Hành vi đã kiểm thử |
|---|---|
| Thu hồi/rút/gỡ đã commit | Request kế tiếp bị từ chối (12 request song song) |
| Request đang chạy | Hoàn tất với trạng thái tại thời điểm quyết định (một giao dịch READ COMMITTED; cửa sổ ≈ mili-giây của request đó) |
| Redis mất | Kết quả quyết định không đổi (không dùng Redis); audit từ chối vẫn ghi |
| Nhiều instance | Không trạng thái quyền trong bộ nhớ; chỉ PostgreSQL |
| Đua rút đồng thuận ∥ PUT grant | Khóa tư vấn `grants:{subject}`; không còn grant hoạt động sau rút (lặp 6) |

## 8. Kết quả kiểm thử (chạy thật)

| Lệnh | Exit | Kết quả |
|---|---|---|
| `npm run lint` (backend) | 0 | sạch |
| `npx tsc --noEmit` | 0 | sạch |
| `npm test` (unit) | 0 | 4 suite, **82** test |
| `npm run test:int` | 0 | 11 suite, **216** test (124 s), gồm access-grants 24, access-flow 36, access-perf 5, migrations 6 |
| `npm run build` | 0 | |
| `npx prisma validate` | 0 | |
| `npm run db:status` | 0 | 9 migration, DB `puso` up to date |
| `npm run db:immutable` | 0 | 6 migration đã commit không đổi |
| `npm run db:drift` | 0 | không lệch giữa migration và schema |
| `npm audit --omit=dev` | 0 | 0 lỗ hổng |
| `npm audit` (đầy đủ) | **1** | 20 moderate, toàn bộ ở devDependencies của Jest (đã biết; không dùng `--force`; xem PHASE_REGISTRY §3) |
| Frontend `npm run lint` / `tsc --noEmit` | 0 / 0 | |
| Frontend `vitest run` | 0 | 6 file, **142/142** (không đổi so với RC) |
| Gitleaks `git` (lịch sử, 11 commit) | 0 | không có rò rỉ |
| Gitleaks `dir` (`backend/src`, `test`, `prisma`, `docs`) | 0 | không có rò rỉ |
| Docker build `runtime`, `migrate` | 0 | |
| Trivy `--ignore-unfixed` (cả hai image) | 0 | |
| Trivy không `--ignore-unfixed` (cả hai image) | **1** | 17 phát hiện OS mỗi image (§9) |

* Cổng phủ hợp đồng của teardown (mỗi operation `x-implemented` có ≥ 1 trao đổi 2xx, mọi trao đổi khớp spec) đạt trong lần chạy đầy đủ.
* Một lệnh `gitleaks dir` ban đầu truyền hai đường dẫn và quét nhầm hệ tệp của container (exit 1, 4 phát hiện thuộc `/sys`…); không phải repo. Đã chạy lại từng thư mục như bảng trên.
* GitHub Actions **chưa** chạy.

## 9. Sổ đăng ký lỗ hổng (Trivy, 17 phát hiện HIGH/CRITICAL)

Quét image `runtime` và `migrate` (Debian 12.15). 17 dòng Trivy ứng với **7 CVE phân biệt** trên các gói bên dưới (bảng liệt kê đủ 7; câu “8 CVE” trong bản đầu là **nhầm**, đã đối chiếu lại ở Phase 22 bằng quét lại image `p21` — xem `PHASE_22_REPORT.md` §3, mục 10); **không có** phát hiện gói Node trong image runtime. **Không** triệt tiêu phát hiện (không `.trivyignore`); **không** tuyên bố image sạch lỗ hổng. Owner: nhóm backend PUSO (người vận hành image). Mục tiêu: quyết định image nền ở Phase 31 (Operations Readiness), trước mọi triển khai production.

| CVE | Gói / phiên bản | Mức | Có bản vá? | Phơi nhiễm runtime | Khả năng khai thác | Giảm thiểu đã áp dụng | Rủi ro còn lại | Owner | Phase mục tiêu |
|---|---|---|---|---|---|---|---|---|---|
| **CVE-2023-45853** | zlib1g `1:1.2.13.dfsg-1+deb12u1` | **CRITICAL** | Không (`will_not_fix`) | Thư viện nạp bởi mọi tiến trình; lỗi nằm ở `zipOpenNewFileInZip4` (tạo zip, minizip) — Node dùng zlib riêng đi kèm binary, **ứng dụng không gọi minizip** | Thấp: cần mã gọi API minizip với đầu vào kẻ tấn công kiểm soát; không có trong ứng dụng | Không chạy `zip` trên đầu vào ngoài; image không có shell tương tác công khai; chạy uid 1000, FS đọc | Không loại bỏ được nếu còn Debian 12 (`will_not_fix`). **Chặn production cho tới khi quyết định đổi base** hoặc chấp nhận rủi ro có ghi nhận | PUSO backend | 31 |
| CVE-2026-53613 | util-linux: bsdutils, libblkid1, libmount1, libsmartcols1, libuuid1, mount, util-linux, util-linux-extra | HIGH | Chưa (`affected`) | `mount` TOCTOU cần quyền chạy `mount`; image chạy uid 1000, **bit setuid/setgid đã gỡ** (Dockerfile) | Thấp: cần người dùng cục bộ chạy `mount` + đặc quyền | Gỡ setuid/setgid; không có shell từ xa; container không privileged | Còn nếu chạy privileged/`CAP_SYS_ADMIN` (không cấu hình như vậy) | PUSO backend | 31 |
| CVE-2026-41992 | gzip `1.12-1` | HIGH | Hoãn (`fix_deferred`) | Chỉ khi có tiến trình gọi `gzip` với tệp độc hại; ứng dụng không gọi | Thấp | Ứng dụng không xử lý tệp nén bằng gzip nhị phân | Có thể gỡ gzip khỏi image ở bản sau | PUSO backend | 31 |
| CVE-2026-54369 | libacl1 `2.3.1-3` | HIGH | Hoãn | Thư viện nạp bởi coreutils; chỉ khi thao tác ACL | Thấp | Không đặt ACL từ đầu vào ngoài | Thấp | PUSO backend | 31 |
| CVE-2026-16742 | libsystemd0, libudev1 `252.39-1~deb12u2` | HIGH | Hoãn | Không chạy systemd/udev trong container | Rất thấp | Không có daemon systemd | Thấp | PUSO backend | 31 |
| CVE-2025-69720 | ncurses: libtinfo6, ncurses-base, ncurses-bin `6.4-4` | HIGH | Chưa (`affected`) | Chỉ công cụ terminal; ứng dụng không dùng | Thấp | Không có phiên tương tác từ ngoài | Thấp | PUSO backend | 31 |
| CVE-2026-9538 | perl-base `5.36.0-7+deb12u4` | HIGH | Hoãn | Perl chỉ dùng bởi script dpkg; không chạy ở runtime | Thấp | Ứng dụng không gọi Perl | Có thể gỡ perl-base (phụ thuộc dpkg) — chưa làm | PUSO backend | 31 |

Đã làm cho cả hai stage (`runtime`, `migrate`): `apt-get upgrade`, gỡ `npm`/`npx`/`corepack` (loại các phát hiện gói Node đi kèm), gỡ bit setuid/setgid. `migrate` có thêm sửa riêng khi quét (các gói Node trong npm đi kèm) — đã loại.
**Phương án image khác đã đánh giá:** `debian:trixie-slim` — 84 phát hiện (xấu hơn); `alpine` — 0 phát hiện OS nhưng cần đổi libc (musl) → argon2/Prisma `binaryTargets`, kiểm thử lại — **hoãn** (ghi như lựa chọn để quyết định ở Phase 31, câu hỏi mở 14). Không chuyển ở Phase 21 vì đổi libc là thay đổi runtime lớn không thuộc phạm vi.
**Kết luận rủi ro:** rủi ro chưa xử lý ở mức không chấp nhận được để production (CRITICAL không vá được) → **là chặn production**; không ảnh hưởng dev/test cục bộ.

## 10. Test thời gian (3.3)
* **Nguyên nhân:** so sánh thời gian trung vị giữa “tài khoản tồn tại” và “không tồn tại” khi máy tải (nhiều worker, Argon2id) dao động quá dung sai; không phải rò rỉ thật.
* **Sửa:** (1) test **cấu trúc, tất định**: spy `PasswordHasher` — đăng nhập sai với số tồn tại / số không tồn tại / dạng email đều gọi `verify` **đúng một** lần; đăng ký với số đã có và số mới đều gọi `hash` đúng một lần mỗi request. Việc SMS không nằm trong đường đồng bộ do kiến trúc hàng đợi `sms-delivery` (Phase 19.1, M-1) đảm bảo, không do test này chứng minh. (2) giữ test thời gian nhưng so sánh **giá trị nhỏ nhất** của 9 mẫu xen kẽ (ước lượng sàn nhiễu của phần việc cố định), tỉ lệ trong (0,5; 2) — không nới dung sai.
* **Giới hạn của test thời gian:** chỉ phát hiện chênh lệch lớn (cỡ một lần băm Argon2), không chứng minh hằng thời gian; phụ thuộc máy; có thể thất bại giả hoặc bỏ sót chênh nhỏ. Bằng chứng chính là test cấu trúc.

## 11. Xóa tài khoản không Idempotency-Key (3.4)
`POST /me/deletion-request` không đánh dấu `@Idempotent` (không cần header; kho idempotency lưu băm body — body chứa mật khẩu sẽ tạo dấu vân tay từ mật khẩu). An toàn bằng: khóa tư vấn theo người dùng + chỉ mục duy nhất `pending`. Test: ba request đồng thời (hai token) → đúng **một** 202, phần còn lại 401/409; đúng 1 dòng `deletion_requests`, đúng 1 audit; sau đó chính tài khoản không xác thực được nữa; `idempotency_keys` của người dùng = **0** dòng (không dấu vân tay từ mật khẩu). Không mở rộng vòng đời xóa.

## 12. Hiệu năng (dữ liệu tổng hợp, máy dev, một process)
Bộ dữ liệu: 1 người xem × 300 thành viên × 10 grant + 3 000 cặp nhiễu × 10 grant = **33 213** dòng grant.

| Phép đo | Kết quả |
|---|---|
| Số truy vấn `effectiveAccess` | **1** cho 300 thành viên và cho 0 thành viên (không N+1) |
| Số truy vấn `decide` | 1 (tự), 2 (grant), 2 (người lạ) |
| EXPLAIN (danh sách 300) | 8,8 ms thực thi; 1 chủ thể 0,10 ms; dùng `access_grants_by_grantee_idx`, `care_relationships_active_idx`, `consent_records_user_time_idx`; không seq scan |
| Độ trễ `decide` | p50 2,4 ms • p95 3,0 ms |
| Độ trễ `list(300)` | p50 11,1 ms • p95 13,3 ms |
| 100 quyết định song song | 68,8 ms tổng |
| HTTP đọc của chính mình | p50 6,6 ms • p95 7,6 ms |
| HTTP đọc thành viên có grant | p50 14,4 ms • p95 19,7 ms (chênh ≈ 7,8 ms, gồm ghi audit) |

**Giới hạn:** một máy, một process, dữ liệu tổng hợp, DB nóng, không tải mạng. **Không** là tuyên bố scale production; đo tải thật thuộc Phase 30. Không thêm hạ tầng (không cache).

## 13. Quyết định bảo mật
BD-37…BD-43 trong `BACKEND_DECISIONS.md`. Điểm đáng chú ý: không cache quyết định; 404 đồng nhất cho người lạ/chủ thể bị khóa; audit từ chối chỉ khi có quan hệ và bị giới hạn 1/5 phút; grant luôn do chủ dữ liệu; hook rút đồng thuận cùng giao dịch.

## 14. Sai khác, giới hạn, chặn ngoài
**Sai khác so với thiết kế:** `ACCESS_CONTROL.md` §9 (lời mời không token; 403 không có `reason`; thêm hủy lời mời/yêu cầu).
**Chưa làm (không giả lập):**
* `care-tasks`/nudge (cần phạm vi ghi, BD-11); `GET /me/provider-connections`; `GET /resources/{kind}/{id}/owner`.
* `FamilyMember.status` và `device` là `null` tới Phase 22/23 (chưa có dữ liệu thật).
* Không có người dùng cơ sở y tế, không có endpoint đọc cho họ, không có API tạo yêu cầu dữ liệu (Phase 26+); grant `provider` được lưu nhưng chưa được đánh giá.
* Không có thao tác ghi dùng `read_write`.
* Đường chấp nhận lời mời với số **chưa** xác thực chỉ kiểm thử ở mức logic đơn vị, chưa qua HTTP.
* Số điện thoại bị tái cấp trong 7 ngày hiệu lực lời mời (rủi ro còn lại, BD-38).
* Xóa người dùng đã có `consent_records` bị chặn bởi FK Phase 20 (quy trình xóa thật vẫn mở, câu hỏi mở 10).
* Chênh lệch năm sinh (frontend nhập năm) so với ngày sinh đầy đủ (API): **chưa giải quyết**, không bịa ngày sinh — `FRONTEND_API_MAPPING.md` §3.2/§3.3.
**Chặn ngoài:** image Debian (§9), văn bản đồng thuận pháp lý, nhà cung cấp SMS/email, CI từ xa (cần quyền push), quyết định BD-11.

## 15. Phạm vi Phase 22 (nguyên văn từ PHASE_REGISTRY)
> ### Phase 22 — Health Data Core
> - **Phạm vi:** `health-data`: partition, nhập tay, ingest lô, rollup, latest/series/baselines.
> - **Tiêu chí chấp nhận:** màn 04–06e, 71 có dữ liệu qua API (contract test).

Phase 22 **chưa bắt đầu** và không được tự khởi động. Giao diện tái sử dụng cho Phase 22: `AccessPolicy.authorize({actor, subject, action, resourceType})` + `RESOURCES` (thêm tài nguyên mới = thêm một dòng ánh xạ → scope; tài nguyên không có trong bảng bị từ chối), `effectiveAccess` cho danh sách, `auditRead`.

## 16. Việc dọn dẹp
Chỉ xóa tệp tạm do phase này tạo (`.scratch_*.log`, `.scratch_trivy/` ở gốc repo, chưa theo dõi bởi git). Không đụng báo cáo audit cũ.
