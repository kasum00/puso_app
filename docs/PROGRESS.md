# PROGRESS

- 75/75 màn hình có trang thực (xem SCREEN_REGISTRY.md) + bảng Interactive States (DEV).
- `npm run lint`, `npm run typecheck`/`tsc`, `npm test` (25 test), `npm run build`, `npm run test:e2e` (6 test): đã chạy và đạt.
- QA hình ảnh 390×844: đã chụp từng nhóm màn hình, không tràn ngang.

## Việc còn lại / chưa làm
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

Tests after Phase 11: 57 unit/integration tests passing (services 25 → +permissions 23, accessibility 9).
