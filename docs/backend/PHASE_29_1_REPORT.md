# Phase 29.1 — Hoàn thiện tích hợp frontend (báo cáo)

> Tiếp nối commit `5654bf2`. **Chưa phải Phase 30; chưa push/deploy.** Mọi chặn production cũ vẫn còn (xem §7).

## 1. Độ phủ kết nối (75 màn, đếm tự động từ `FRONTEND_API_MAPPING.md`)

| | R | P | U | D | D23 | L |
|---|---|---|---|---|---|---|
| Trước (Phase 29) | 21 | 6 | 4 | 33 | 7 | 4 |
| **Sau (29.1)** | **61** | **2** | **2** | **0** | 7 | 3 |

R = adapter thật + trạng thái rỗng/lỗi trung thực. P = 04 (mục việc chăm sóc ẩn), 11 (nudge ẩn). U = 12d (care-task), 24 (thanh toán). D23 = thiết bị (hoãn hợp lệ). **Không còn màn bị hoãn tùy tiện (D = 0).** Chỉ một phần R có hành trình E2E riêng (danh sách trong mapping); phần còn lại được kiểm bằng kiểu/đơn vị.

Nhóm service mới nối: `user, health, appointment, program, record, report` + mời/quyền/yêu cầu của `family`. Chế độ `http` **không bao giờ** phục vụ dữ liệu mock (nhóm chưa nối ném `NotConnectedError`); `device` trả "chưa khả dụng" trung thực. Fixture duyệt thiết kế chỉ ở chế độ mock.

## 2. Đã nối trong 29.1
- **Hồ sơ/onboarding/tài khoản:** `PATCH /me`, `PUT /me/health-profile`, `PUT /me/medical-history`, cân nặng, 3 đồng thuận, hoàn tất onboarding; **đổi mật khẩu** và **yêu cầu xóa tài khoản** (màn 20).
- **Sức khỏe:** số đo mới nhất/chuỗi/nhập tay (thêm, sửa, xóa); chỉ số trống hiện "—/Chưa có số đo"; không nhận định "Ổn định/Tốt" tự bịa; đường cơ sở chỉ khi có.
- **Gia đình:** mời (Idempotency-Key, không SMS — UI nói rõ), hộp thư lời mời, xem quyền (người thân), yêu cầu quyền, chủ dữ liệu cấp/thu hồi/duyệt yêu cầu và yêu cầu dữ liệu từ cơ sở.
- **Chăm sóc:** cơ sở/bác sĩ/lịch trống/yêu cầu đặt lịch (luôn `pending`), kết nối cơ sở, theo dõi sau khám (không hướng dẫn thuốc giả).
- **Hồ sơ y tế:** vé tải lên → PUT kho → quét (pending/clean/infected/failed) → tải xuống URL 60 s; 409/410/503 có thông báo riêng.
- **Báo cáo:** báo cáo cá nhân/gia đình, bản chụp, liên kết chia sẻ (hiện một lần), thu hồi.
- **Mục tiêu/chương trình:** mục tiêu (tạo/ghi nhận/trạng thái/tóm tắt tuần), chương trình + đăng ký (`consentConfirmed`) + hành động; rỗng trung thực tới khi có nội dung được duyệt.
- Bỏ nội dung bịa trong LIVE: tên mẫu, "BS. CKII Lê Hoàng Nam", lịch sử thanh toán, "Bố — 138/86", thẻ trạng thái xanh khi chưa có số đo.

## 3. Ổn định hóa
- **BD-80 (mất phiên khi tải lại lúc refresh): GIẢI QUYẾT bằng BD-85** (hotfix sau phê duyệt). Phương án client chỉ giảm nhẹ (1 đạt/5 thất bại). Sửa phía máy chủ: cửa sổ phục hồi 3 s (`REFRESH_GRACE_SECONDS`, 0 = tắt) chỉ cho token liền trước, phiên còn sống, kế nhiệm chưa dùng; trả lại đúng cùng kế nhiệm (dẫn xuất HMAC, không lưu plaintext), không nhánh song song, không gia hạn; ngoài cửa sổ/token cũ hơn vẫn là reuse → thu hồi. Rủi ro phát lại còn lại và cách giảm thiểu: BD-85. 9 test tích hợp mới + E2E thật không chờ network idle (3/3 đạt; trước sửa thất bại).
- **Jest timeout (BD-83):** nguyên nhân xác nhận bằng spec thăm dò — `testTimeout` khai báo theo project bị Jest bỏ qua (mặc định 5 s). Sửa: `jest.setTimeout(30_000)` ở `contract-setup.ts` (giá trị đã khai báo từ trước; không tăng toàn cục, không retry). Kết quả chạy: xem §4.
- Phát hiện thêm: cấu hình E2E thật kế thừa `NODE_ENV=development` từ `backend/.env` nên bản build frontend ở chế độ dev (lộ bộ chọn "Demo") → đặt `NODE_ENV=production` cho build.
- Phát hiện: refresh bị 429/lỗi mạng vẫn đẩy `/welcome` dù cookie còn hợp lệ (BD-82, chưa có màn thử lại).

## 4. Kiểm chứng
Cổng chất lượng đầy đủ (script gate p291), kết quả thực:
- Backend: openapi:sync, lint, typecheck, build, unit, prisma validate, db:status, db:immutable, db:drift — **đạt**. **Integration: 29 suite / 526 test đạt trong lần chạy đầu** (mặc định `--runInBand`, timeout 30 s do `jest.setTimeout`); chưa chạy lặp nhiều lần nên **không tuyên bố hết chập chờn**, chỉ nguyên nhân cấu hình đã xác nhận được sửa.
- Frontend: lint, typecheck, vitest (157), build — **đạt**; E2E mock 11/11 đạt; **E2E thật (gate đầu): 13 đạt, 1 `fixme` (BD-80) — đã gỡ `fixme` ở hotfix BD-85, xem §8**.
- `npm audit --omit=dev`: sạch. `npm audit` (cả dev): 20 mức moderate — như trước, không đổi.
- Gitleaks (src, docs, .github, git, e2e-real, risk-engine): đạt. Trivy (HIGH/CRITICAL có bản vá) cho 3 image (backend, migrate, risk-engine): **0**; có cờ thất bại khi tính cả lỗ hổng chưa có bản vá của Debian (ví dụ backend 17: 16 HIGH, 1 CRITICAL) — không đổi so với Phase 29, vẫn là chặn production.
- Sau khi gate chạy, đã sửa thêm (client refresh, FollowUp/DataAccessRequest, lint E2E) và **chạy lại**: tsc, eslint, E2E thật 13/1 skipped đạt. vitest không chạy lại sau các chỉnh sửa cuối (không đụng logic được test).

## 5. E2E thật mới (`e2e-real/phase291.spec.ts`, backend + worker + ClamAV + MinIO thật)
1. Tải lại ngay khi đang refresh (6 lần, 40–340 ms, không `networkidle`) — phiên giữ nguyên (BD-85).
2. Số đo huyết áp lưu ở máy chủ, còn sau reload; đổi mật khẩu thật (mật khẩu cũ 401, mới 200).
3. Lời mời (chủ dữ liệu chấp nhận trên UI) → yêu cầu quyền → cho phép → thu hồi: người thân mất quyền ngay.
4. Yêu cầu đặt lịch: luôn `pending`, không khẳng định đã đặt.
5. Tệp hồ sơ: tải lên → quét sạch → tải xuống; EICAR → bị cách ly, nút tải bị khóa, API trả 410.
6. Báo cáo cá nhân: bản chụp + liên kết hiện đúng một lần, thu hồi → `revoked`.
7. Đáp ứng/thị giác: 17 màn nối thật × 4 khổ (320/390/768/1440), không tràn ngang, không bị đẩy ra /welcome; 34 ảnh tham chiếu tại `docs/visual/phase29_1/` (390 và 1440).
E2E cũ (7) giữ nguyên (đã tách helper sang `e2e-real/helpers.ts`).

## 6. Kiểm tra thị giác/đáp ứng
- Ảnh tham chiếu live: `docs/visual/phase29_1/` (17 màn, 390 và 1440). Kiểm tra tràn ngang 320/390/768/1440 trong E2E: 0 lỗi. Đã kiểm tay 2 ảnh (Cá nhân, Kế hoạch): không bộ chọn "Demo", trạng thái rỗng đúng.
- **Hồi quy mock** bằng `scripts/visual-audit.mjs` (bản build mock, 75 màn × 5 job base/320/768/1440/xl320, so với `docs/visual/report.json`): 0 lỗi, 0 lỗi console, **68 vấn đề bố cục = 68 cũ (0 hồi quy)**; 81 ảnh base so với tham chiếu: không ảnh nào lệch kích thước >3%.

## 7. Chặn còn lại (giữ nguyên + BD-84; BD-80 đã đóng bằng BD-85)
Care-task/nudge (BD-11), thanh toán, `GET /resources/{kind}/{id}/owner` chưa triển khai (UI để máy chủ cưỡng chế quyền), báo cáo gia đình không có liên kết, chương trình phòng ngừa/danh mục cơ sở rỗng tới khi có nguồn thật; Phase 23 (thiết bị), LLM, mô hình nguy cơ, tích hợp bệnh viện, SMS/push, điều phối cấp cứu; mọi chặn production cũ (hosting BD-15, pháp lý, pentest, PITR…). Chưa có E2E riêng cho một số màn R (xem mapping).

## 8. Hotfix BD-80 → BD-85 (đã được phê duyệt) — bằng chứng thực
- **Triển khai:** `REFRESH_GRACE_SECONDS` (mặc định 3, 0 = tắt); phục hồi chỉ cho token liền trước, trong cửa sổ, phiên sống, kế nhiệm chưa dùng; trả đúng cùng kế nhiệm (HMAC dẫn xuất từ băm token trước — không lưu plaintext, không log); không xoay thêm/nhánh song song/gia hạn; đồng thời: bên thua cuộc đua phục hồi thay vì bị coi là trộm. Chi tiết, rủi ro phát lại còn lại và giảm thiểu: BD-85; `SECURITY_ARCHITECTURE.md` đã cập nhật.
- **Test mới** `auth-refresh-recovery.spec.ts` (9): cùng kế nhiệm + không nhánh thứ hai + audit; 3 request đồng thời → 3×200 cùng cookie; hết cửa sổ (1 s, chờ thật) → reuse; token cũ hơn một bậc → reuse; kế nhiệm đã dùng → reuse; đăng xuất/thu hồi/hết hạn phiên → không phục hồi; cách ly phiên/người dùng; không lưu plaintext. `auth.spec` và `notifications.spec` chạy với grace=0 để giữ nguyên các kiểm tra reuse nghiêm ngặt (notifications bị lộ ra ở gate vì phát lại tức thì giờ được phục hồi).
- **E2E thật:** gỡ `fixme`; tải lại ở 40–340 ms không `networkidle`: **trước sửa thất bại, sau sửa 3/3 đạt**; trong gate: **14/14 đạt**, mock 11/11, vitest 157/157 (chạy lại sau các chỉnh sửa cuối).
- **Gate đầy đủ (p2911):** mọi bước đạt, trừ: (a) `int` lần đầu: 533/535 — `notifications.spec` (do grace, đã sửa như trên) và `phase25-perf` ("no OTP sent" — chập chờn chờ OTP **đã có từ trước, nguyên nhân chưa xác định**, đạt khi chạy riêng); chạy lại toàn bộ `test:int`: **30 suite / 535 test đạt**; (b) `npm audit` đầy đủ (20 moderate) và Trivy tính cả lỗ hổng chưa có bản vá: không đổi, vẫn là chặn production; Trivy bản đã vá: 0.
- **Chưa giải quyết/trung thực:** flake `phase25-perf` (OTP wait) xảy ra 1 lần trong gate đầu, không tái hiện ở 2 lần chạy sau; chưa tìm được nguyên nhân, không tăng timeout/retry. Mọi chặn production cũ còn nguyên.

