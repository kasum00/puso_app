# PROGRESS

- 75/75 màn hình có trang thực (xem SCREEN_REGISTRY.md) + bảng Interactive States (DEV).
- Kết quả kiểm thử cuối (Phase 15): lint, typecheck, 142 unit, build, 11 E2E — đạt (xem TEST_REPORT.md).

## Trạng thái sau Phase 9 (lịch sử — các mục dưới đây đã được xử lý ở Phase 11)
- Chưa so khớp pixel-perfect từng màn hình với Stitch (đã bám bố cục, màu, chữ, nội dung tiếng Việt).
- Quyền chia sẻ gia đình mới áp dụng cho `vitals` (dashboard, chi tiết, báo cáo) và `records`; các phạm vi `alerts`, `meds`, `sos` chưa chặn ở mọi màn hình.
- Chỉ nhập tay huyết áp; đường huyết/cân nặng/nhiệt độ chưa hỗ trợ.
- Cài đặt "chế độ đơn giản" và "đọc giọng nói" chỉ lưu lựa chọn.

## Phase 10 — Business Requirements Audit (02–03/12/2026)
- Tìm thấy `PUSO APP UX_UI.docx` (thư mục cha) → đã trích xuất toàn văn và đối chiếu. Blocker "thiếu DOCX" của phiên trước được gỡ.
- Tạo `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` (124 yêu cầu, phân loại Fully/Partial/Missing/Simulation/Deferred/Out of scope).
- Phát hiện chính: quyền gia đình chỉ kiểm tra rải rác trong vài component (service trả dữ liệu mọi thành viên, truy cập URL trực tiếp bị lộ); chế độ chữ lớn không có tác dụng (token chữ dùng px); chế độ đơn giản/đọc giọng nói chỉ lưu cờ; một số màn hardcode số liệu (Báo cáo gia đình, Chia sẻ báo cáo nhắc "ECG").

## Phase 11 — Core functional completion (frontend)

### 11.1 Family-sharing permissions (centralized)
- Single policy module `src/services/access/policy.ts` (10 scopes, 5 presets from DOCX X.4, default-deny, `AccessDeniedError`).
- Enforced at 4 levels: **route** (`ScreenGate` on screens 06–06e, 07, 07a, 10, 15e, 18a, 71, 75 — blocks direct URLs), **component** (`useAccess`, `PermissionDenied` with "request access"), **service** (`guard()` on every member-scoped call in the mock services), **selector** (`redactMember`, `filterAlerts/Appointments/Tasks/Notifications`, dynamic reports with `excluded` scopes).
- On grant/revoke: `onPermissionChanged` removes inactive cached queries, resets active ones and clears AI chat history → no stale data after revoke.
- Medical card, SOS contact, family/personal reports, report-sharing contents are now derived from data (no hardcoded names/values). Removed "ECG" claim.
- Frontend enforcement is **simulation only**; backend must enforce the same policy (see BACKEND_INTEGRATION_PLAN).
- Bug fixed: AI guardrail Vietnamese word-boundary regex lost `\p` escape inside a template literal (lint caught it; regression test added).

### 11.2 Manual entry
- 7 metrics (BP + optional pulse, glucose + meal context, weight, temperature, HR, SpO₂, sleep h/m), date/time, note ≤200.
- Shared validation `validateManual` (UI + service): type, range, decimals, sys>dia, no future, ≤90 days back. Separate non-diagnostic `referenceNote`.
- Edit / delete (with confirm). Source always "Người dùng nhập — chưa xác minh". Manual values flow into latest vitals, charts (hollow marker + legend), history, Health Overview (new weight/glucose rows), reports.

### 11.3 Accessibility
- Font tokens converted px → rem (and 125 icon sizes); 3 text sizes Tiêu chuẩn/Lớn/Rất lớn (100/115/130%).
- High contrast: darker text, 2px borders, underlined links, outlined status pills, strong focus ring (not colour-only).
- Simple mode: Home shows 2 vitals + quick actions, hides AI card & family list; Health hides HRV/stress/sparkline; charts single-line with fewer labels. SOS, alerts, privacy remain.
- Voice: `useSpeech` (Web Speech API, prefers vi-VN, honest when no Vietnamese voice / unsupported), `ReadAloudButton` on Home, vital detail, alert detail, medications. Only on user tap; stops on navigation.
- UI prefs persisted (localStorage, no health data, migrated v1→v2); mock health DB moved to sessionStorage and legacy localStorage key removed at startup.

### 11.4 Audit of incomplete actions
- All 75 registry pages exist; all literal internal links resolve to registry routes.
- 11 actions navigated/claimed success even when the service failed → now use `useAct().attempt()` and only proceed on success.
- OTP "Gửi lại mã" now gives (simulated) feedback; medication banner no longer claims a specific synced prescription for every member.
- Remaining intentional limitations (backend-required, shown honestly): plan change (Subscription), real BLE pairing, real SMS/OTP, SOS dispatch/115, file upload storage, account deletion.

Tests after Phase 11: 57 unit/integration tests passing (services + ui 25, permissions 23, accessibility 9).

## Phase 12 — Visual audit & refinement (03/12/2026)
- `scripts/visual-audit.mjs`: chụp + đo bố cục 75 màn × 8 kích thước + cỡ chữ Rất lớn, có timeout từng bước, checkpoint `progress.jsonl` để chạy tiếp, 3 worker song song. Lần chạy đầu bị treo trên bản build cũ → dừng, giữ ảnh, viết lại script; lần chạy cuối 825/825, 0 lỗi.
- So sánh cả 75 cặp ảnh app/Stitch bằng mắt. Sửa 4 lỗi thật: 05 sparkline tràn ở 320px; 08 nút Gửi lệch ở Rất lớn/320; 08a thanh nhập hỏi tiếp bị thanh điều hướng che; 22 cảnh báo chưa đọc dùng sai màu trạng thái. Đo lại 4 màn ở 10 cấu hình: hết phát hiện (trừ dương tính giả đã xác minh).
- Kết quả: `docs/VISUAL_AUDIT.md`, ảnh `docs/visual/`.

## Phase 13 — Route, journey, negative tests
- `routes.test.tsx` (84): mọi route render; URL sai → "Không tìm thấy trang"; tham số sai; chuyển hướng khi chưa đăng nhập; URL trực tiếp bị chặn khi không có quyền.
- 5 E2E mới: nhập tay sửa/xóa, thu hồi quyền khi đang xem + URL trực tiếp + tải lại, cỡ chữ Rất lớn giữ sau tải lại, tải lại/back/forward, đăng xuất.

## Phase 14 — Performance, dependency, security, clinical safety
- Font icon 4 MB → 18 KB; zod tách chunk riêng.
- `npm ci` sạch không cần `--legacy-peer-deps`; giữ TypeScript 5.9; không chạy `npm audit fix --force`.
- Bảo mật frontend (SECURITY_REVIEW.md): đăng xuất xóa cache + chat; dữ liệu demo chuyển sessionStorage; chi tiết hồ sơ không tải hồ sơ mọi thành viên. **Frontend không phải ranh giới bảo mật** — backend phải thực thi.
- An toàn lâm sàng: nhãn trạng thái suy ra từ số đo; hiển thị thiếu dữ liệu; văn bản SOS nói rõ "chưa gửi thật"; vị trí là mẫu (chưa dùng GPS).

## Phase 15 — Final verification & packaging
- Lint, typecheck, 142 unit, build, 11 E2E chạy lại trên mã nguồn cuối: đạt.
- Cập nhật README, CHANGELOG, DECISIONS, RTM, SCREEN_REGISTRY, VISUAL_AUDIT, TEST_REPORT, SECURITY_REVIEW, KNOWN_LIMITATIONS, BACKEND_INTEGRATION_PLAN.
- Đóng gói `puso-app-v2.zip` (không gồm node_modules, dist, kết quả test, .git, bí mật, cache).

## Phase 16–17 — System architecture & backend design (03/12/2026)
- 17 tài liệu trong `docs/backend/` (xem `docs/backend/BACKEND_PROGRESS.md`): kiến trúc modular monolith NestJS + PostgreSQL 16 + Redis/BullMQ, 21 module, DDL 64 bảng + ERD, kiến trúc dữ liệu sức khỏe, ma trận phân quyền, bảo mật, threat model (35 mối đe dọa), REST API + `openapi.yaml` (133 operation, hợp lệ OpenAPI 3.1), ánh xạ 75 màn hình → API, AI/risk, PUSO Watch, triển khai, lộ trình Phase 18–31, 20 quyết định (3 còn mở).
- Kiểm chứng: `openapi-spec-validator` đạt; 18 sơ đồ Mermaid render được bằng mermaid 10.9.1; endpoint/bảng trong mapping khớp OpenAPI/DDL; Vitest 142/142 (không đổi mã frontend).
- Chưa triển khai backend. Phụ thuộc ngoài (phần cứng, lâm sàng, bệnh viện, SMS/LLM/hosting, pháp lý) đánh dấu [EXT]/[CẦN XÁC NHẬN].
