# PHASE 20 REPORT — Identity, Health Profile, Consent and Audit

**Trạng thái:** 🟡 xong và kiểm chứng **cục bộ**; GitHub Actions **chưa chạy** (chưa push). Commit: xem `git log --grep "Phase 20"`. Frontend giữ nguyên RC `ee7f3eb`. Không bắt đầu Phase 21.

## 1. Tóm tắt
Phase 20 thêm 10 operation `x-implemented` (tổng 26), 2 migration tiến, 4 bảng mới, và 4 module (`users`, `health-profile`, `consent`, `audit`). Mọi dữ liệu chỉ của chính người gọi: chủ thể luôn lấy từ access token, không có `memberId`/`userId` do client gửi.

## 2. Phạm vi đã triển khai
| Operation | Ghi chú |
|---|---|
| `PATCH /me` | allowlist 8 trường, `strict`; `onboardingCompleted: true` đặt `onboardingCompletedAt` một lần |
| `GET/PUT /me/health-profile` | thuộc tính, không số đo; `PUT` thay toàn bộ; thiếu = `null` |
| `GET/PUT /me/medical-history` | tự khai; `declaration`: `not_provided`/`none_known`/`provided` |
| `GET /me/consents`, `PUT /me/consents/{purpose}`, `GET /me/consents/history` | sổ chỉ-thêm, theo mục đích, có `textVersion` |
| `GET /me/access-log` | phép chiếu hẹp của `audit_logs`, phân trang con trỏ, `from`/`to` |
| `POST /me/deletion-request` | cần mật khẩu; ghi nhận yêu cầu + ngắt truy cập trong một giao dịch |

**Module mới/sửa:** `modules/users` (`MeService`, schemas), `modules/health-profile`, `modules/consent`, `modules/audit` (đọc), `modules/auth` (`AccountAccessService.confirmPassword`, hook giao dịch trong `setAccountStatus`, export `requestContext`/`PASSWORD_MAX`), `common/identity/me.ts` (di chuyển, tránh vòng phụ thuộc), `common/validation/dates.ts`, rate limit `reauth_fail`.

## 3. Cơ sở dữ liệu
- `20261205000000_identity_consent`: `user_profiles.onboarding_completed_at`; `health_profiles`; `medical_history_items`; `consent_records` (trigger chỉ-thêm, `puso_app` chỉ SELECT/INSERT); `deletion_requests` (chỉ mục duy nhất một yêu cầu `pending`/người).
- `20261205000100_medical_history_status`: `health_profiles.medical_history_status`. Là migration riêng vì migration đầu đã áp vào DB dev.
- Không sửa migration đã commit; `db:immutable` báo 4 migration cũ không đổi. Không reset DB nào; migration áp vào `puso` và `puso_test` bằng `migrate deploy`.

## 4. Quyết định bảo mật và quyền riêng tư
BD-33 (xóa tài khoản), BD-34 (đồng thuận), BD-35 (hồ sơ/tiền sử), BD-36 (nhật ký truy cập); THREAT_MODEL T41–T47; SECURITY_ARCHITECTURE §1.7. Điểm chính: mass assignment bị chặn bằng schema `strict`; audit chỉ ghi tên trường/mã; `no-store`; mật khẩu không đi qua kho idempotency; bản nháp đồng thuận (version 0) bị từ chối khi cấp ở staging/production.

## 5. Vòng đời xóa tài khoản
| Bước | Trạng thái | Phase 20 |
|---|---|---|
| 1. Đã yêu cầu xóa | `deletion_requests.pending` | ✅ |
| 2. Đã ngắt truy cập | `users.status = deletion_pending`, mọi phiên thu hồi (`account_deletion`) | ✅ cùng giao dịch với (1) |
| 3. Đang xử lý xóa dữ liệu | — | ❌ chưa có worker |
| 4. Đã xóa vĩnh viễn | `deleted_at` | ❌ |

API trả `pending` + `scheduledFor` (+30 ngày theo API_DESIGN); không nói "đã xóa". Chưa có hủy yêu cầu (đăng nhập bị từ chối ở `deletion_pending`), chưa xóa trong bản sao lưu, chưa có thời hạn lưu giữ pháp lý (câu hỏi mở 10). Không đặt thời hạn lưu giữ nào.

## 6. Vòng đời đồng thuận
Cấp → ghi bản ghi mới (kèm `purpose_version`, `expires_at` nếu mục đích có hạn). Gửi lại cùng quyết định → không ghi thêm. Rút → bản ghi `granted=false`; nghĩa là dừng xử lý từ lúc đó, không xóa dữ liệu hay bằng chứng cũ. Phiên bản văn bản đổi → 409 tới khi client gửi phiên bản mới; bằng chứng cũ giữ nguyên. Đồng thuận không thay thế phân quyền.

## 7. Kiểm thử thực tế (chạy cục bộ, 2026-12-06)
| Kiểm tra | Kết quả |
|---|---|
| `npm run lint` (backend / frontend) | sạch / sạch |
| `tsc --noEmit` (backend / frontend) | sạch / sạch |
| Unit backend | 64/64 |
| Integration backend (`--runInBand`, 8 suite) | **149/149** (mới: `identity.spec.ts` 37 test; `migrations.spec.ts` 5 test gồm nâng cấp từ Phase 19 và từ Phase 19.1 + backup/restore) |
| Cổng bao phủ hợp đồng (26 operation, mỗi operation ≥ 1 trao đổi 2xx đã validate) | đạt (chạy toàn bộ) |
| Frontend `vitest` | 142/142 |
| `npm run build`, `prisma validate`, `db:status`, `db:immutable`, `db:drift` | đạt / hợp lệ / up to date / 4 migration không đổi / không lệch |
| `npm audit --omit=dev` | 0 lỗ hổng |
| `npm audit` (toàn bộ) | 20 moderate, chỉ trong devDependencies (Jest); **báo cáo, không tắt, không dùng `--force`** |
| Docker `runtime` + `migrate` build | đạt; image runtime không có prisma/effect/deepmerge-ts/typescript/jest; `jose` nạp được |
| Trivy `--severity HIGH,CRITICAL --ignore-unfixed` (tương đương CI) | **0** |
| Trivy HIGH,CRITICAL **không** `--ignore-unfixed` | **17** (16 HIGH, 1 CRITICAL), toàn bộ gói OS Debian 12, **chưa có bản vá** (trạng thái `affected`/`fix_deferred`/`will_not_fix`: util-linux, ncurses, systemd, gzip, perl-base, libacl, zlib `CVE-2023-45853` CRITICAL will_not_fix). Không có phát hiện ở gói Node. Không dùng `.trivyignore`. |
| Gitleaks lịch sử (10 commit) / diff staged | sạch / sạch |
| GitHub Actions | **chưa chạy** |

Lưu ý trung thực: một lần chạy toàn bộ trước đó có 1 test đo thời gian (`login: unknown account … similar timing`, ngưỡng tỉ lệ 0.5) rớt một lần do máy bận (0.435); chạy lại riêng 2 lần và chạy toàn bộ lần cuối đều đạt. Test thời gian có giới hạn vốn có (xem PHASE_19_1_REPORT).

## 8. Ma trận tiêu chí chấp nhận
| # | Tiêu chí | Bằng chứng |
|---|---|---|
| 1 | Hồ sơ/onboarding lưu và đọc lại | `identity.spec`: onboarding 02c/02f, health profile, tiền sử; **ngoại lệ:** năm sinh (UI chỉ thu năm) và cân nặng (là số đo, Phase 22) — xem FRONTEND_API_MAPPING §3.2 |
| 2 | Chống mass assignment | 11 payload bị 422, DB không đổi |
| 3 | Phạm vi chủ thể | test cách ly A/B; `/members/{id}/...` trả 404 |
| 4 | Đồng thuận có phiên bản, truy vết | test lịch sử, đổi phiên bản, trigger chỉ-thêm (cả `puso_app` và migrator) |
| 5 | Rút đồng thuận | test cấp/rút/cấp; tài liệu BD-34 |
| 6 | Nhật ký chỉ đọc, không lộ | test chiếu hẹp, không có route ghi, UPDATE/DELETE bị chặn |
| 7 | Xóa tài khoản chuyển trạng thái và thu hồi phiên | test cả 2 phiên, access + refresh bị từ chối, Redis mất dữ liệu, song song, refresh đua, giao dịch lỗi |
| 8 | Migration bất biến, kiểm chứng | `db:immutable`, `migrations.spec` |
| 9 | Hợp đồng được kiểm thử | cổng bao phủ + validate mọi trao đổi |
| 10 | Test cũ và mới đạt | mục 7 |
| 11 | Không truy cập chéo người dùng | test cách ly + default-deny trên cả 11 route (anonymous, token giả, phiên thu hồi, tài khoản tạm ngưng) |
| 12 | Blocker pháp lý được ghi | mục 10 |
| 13 | Frontend nguyên vẹn | `git diff ee7f3eb -- src` không đổi; vitest 142/142 |

## 9. Hạn chế còn lại
- Năm sinh ↔ `birthDate`: frontend cần thu ngày sinh đầy đủ (hoặc quyết định sản phẩm khác); API không tự bịa ngày.
- Email chưa xác minh nhưng là định danh đăng nhập thứ hai; 409 cho phép dò email ở người đã đăng nhập (chưa có rate limit riêng).
- `preferredProviderId` chỉ nhận `null`; `CONSENT_LOCKED` chưa phát sinh; danh sách `GET /me/access-log` rỗng cho tới khi Phase 21+ ghi `data.*`.
- Không có worker xóa dữ liệu, hủy yêu cầu xóa, hay tách trạng thái "đang xử lý".
- Đo thời gian cho `deletion` và hiệu năng truy vấn lớn chưa thực hiện; chưa pentest.

## 10. Chặn ngoài
Văn bản đồng thuận được duyệt (L1; hiện version 0); thời hạn lưu giữ pháp lý và xóa trong bản sao lưu (câu hỏi mở 10); CI GitHub chưa chạy (cần quyền push); nhà cung cấp SMS thật; đánh giá bảo mật độc lập. Không tuyên bố tuân thủ pháp luật hay tiêu chuẩn y tế.

## 11. Sai lệch so với kế hoạch đã duyệt
1. Thêm `GET /me/health-profile` và `GET /me/medical-history` (thiết kế chỉ có đọc qua `/members/{id}`, cấm mở sớm) — để "lưu và đọc lại" kiểm chứng được.
2. `POST /me/deletion-request` có body `{ currentPassword }` và không dùng `Idempotency-Key` (cờ `I` trong thiết kế) — vì kho idempotency lưu băm body chứa mật khẩu.
3. `MedicalHistory.declaration` và `medical_history_status` (bổ sung) để giữ phân biệt "chưa trả lời" / "không có".
4. Schema DB lệch nhẹ so với DDL thiết kế (xem DATABASE_DESIGN §3.4.1): bỏ `activity_goal_min`, `unspecified`, `code_system/code`; thêm `goals`, `since`, `deletion_requests`.
5. `Me`/`toMe` chuyển sang `common/identity` để tránh phụ thuộc vòng giữa `auth` và `users`.

## 12. Phạm vi Phase 21 (nguyên văn PHASE_REGISTRY)
**Phase 21 — Access Control & Family.** Phạm vi: PDP `AccessPolicy`, quan hệ gia đình, grant/preset/request, data request (audit H-3). Tiêu chí chấp nhận: 100 % endpoint có `memberId` nằm trong test ma trận. Chặn ngoài: BD-11, preset mặc định (câu hỏi mở 1–2). **Chưa bắt đầu; chờ duyệt rõ ràng.**
