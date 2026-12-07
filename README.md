# PUSO — Prototype ứng dụng chăm sóc sức khỏe (mobile-first web)

Triển khai từ tài liệu nghiệp vụ `PUSO APP UX_UI.docx` và thiết kế Google Stitch: **75 màn hình** + bảng trạng thái tương tác.
**Đây là prototype frontend; toàn bộ dữ liệu và tích hợp là mô phỏng. Không phải thiết bị/phần mềm y tế, không chẩn đoán.**

Công nghệ: React 19 • Vite 8 • TypeScript 5.9 (strict) • Tailwind CSS 3 (token Stitch) • React Router 7 • TanStack Query 5 • Zustand 5 • zod 4 + react-hook-form • Vitest + Testing Library • Playwright.

## Chạy
Yêu cầu Node.js ≥ 20.19 (khuyến nghị 22+) và npm.

```
npm ci                # hoặc npm install — không cần --legacy-peer-deps
npm run dev           # http://localhost:5173 — xem ở khung 390×844
```

Kiểm tra chất lượng:
```
npm run lint
npm run typecheck
npm test              # Vitest: unit + tích hợp + render mọi route
npm run build
npm run test:e2e      # Playwright, dùng Chrome/Edge hệ thống (hoặc đặt PW_CHROME=<đường dẫn>)
```

Công cụ:
```
npm run audit:visual  # chụp & đo bố cục 75 màn hình ở 8 kích thước (cần `npx vite preview --port 4173` đang chạy)
npm run icons:subset  # tạo lại font icon rút gọn khi thêm icon mới (cần Python + fontTools)
```

Đăng nhập demo: số điện thoại bất kỳ, mật khẩu ≥ 6 ký tự; OTP `123456`. Ở chế độ DEV có nút "Demo: …" để đổi trạng thái (loading, lỗi, ngoại tuyến, thiếu dữ liệu…) và đặt lại dữ liệu; `/dev/states` liệt kê trạng thái tương tác.

## Điểm chính
- **Quyền chia sẻ gia đình tập trung** (`src/services/access/policy.ts`): 10 phạm vi, 5 mức chia sẻ, mặc định từ chối, chặn ở route/component/service/selector, xóa cache khi đổi quyền. *Chỉ là mô phỏng — backend phải thực thi.*
- **Nhập chỉ số thủ công** 7 loại, có kiểm tra hợp lệ, sửa/xóa, gắn nguồn "Người dùng nhập".
- **Trợ năng**: 3 cỡ chữ (rem), tương phản cao, chế độ đơn giản, đọc to (Web Speech API, ưu tiên giọng Việt).
- Dữ liệu demo lưu **sessionStorage** (mất khi đóng tab).

## Tài liệu (`docs/`)
| Tài liệu | Nội dung |
|---|---|
| REQUIREMENTS_TRACEABILITY_MATRIX | Truy vết yêu cầu DOCX → màn hình/route/thành phần/test |
| SCREEN_REGISTRY | 75 màn hình, route, file Stitch |
| VISUAL_AUDIT (+ `visual/`) | So sánh với Stitch, kiểm tra 8 kích thước màn hình |
| TEST_REPORT | Số liệu kiểm thử thực tế |
| SECURITY_REVIEW | Rà soát bảo mật frontend (giới hạn) |
| KNOWN_LIMITATIONS | Hạn chế và phần mô phỏng |
| BACKEND_INTEGRATION_PLAN | Kế hoạch tích hợp backend Phase 15 (đã được thay bằng `backend/`) |
| `backend/` | **Phase 16–17:** kiến trúc hệ thống & thiết kế backend — bắt đầu từ `backend/SYSTEM_ARCHITECTURE.md`, `backend/BACKEND_PROGRESS.md`. Mã backend (Phase 18 — nền tảng; Phase 19 — xác thực; Phase 19.1 — gia cố; Phase 20 — danh tính, hồ sơ sức khỏe, đồng thuận, nhật ký truy cập; Phase 21 — kiểm soát truy cập, quan hệ gia đình, chia sẻ dữ liệu (`backend/ACCESS_CONTROL.md`); Phase 22 — lõi dữ liệu sức khỏe: số đo partition, nhập tay, giao diện ingest lô (chỉ chế độ fixture, chưa kết nối thiết bị), rollup, latest/series/baseline (`backend/PHASE_22_REPORT.md`); Phase 24 — cảnh báo (registry quy tắc rỗng), thông báo trong ứng dụng, SOS trung thực (không SMS/push thật, không điều phối cấp cứu; **chưa sẵn sàng production**) (`backend/PHASE_24_REPORT.md`); Phase 25 — thuốc, tuân thủ 14 ngày, hồ sơ y tế và tệp (presigned, ClamAV fail-closed; **chưa sẵn sàng production**) (`backend/PHASE_25_REPORT.md`); Phase 26 — danh bạ, lịch hẹn, báo cáo/snapshot/link chia sẻ, chương trình, mục tiêu (**chưa sẵn sàng production**; danh bạ và chương trình thật khởi đầu rỗng) (`backend/PHASE_26_REPORT.md`); Phase 27 — trợ lý AI và insight (mặc định **không có nhà cung cấp LLM ⇒ `AI_UNAVAILABLE`**; chỉ kiểm thử bằng bộ điều hợp xác định; **chưa sẵn sàng production**) (`backend/PHASE_27_REPORT.md`); Phase 28 — tích hợp nguy cơ (khung: **không có mô hình nào ⇒ `not_available`**, trigger chặn kết quả từ model chưa duyệt, hợp đồng FastAPI riêng; **chưa sẵn sàng production**) (`backend/PHASE_28_REPORT.md`); Phase 23 (thiết bị) hoãn; chưa có endpoint nghiệp vụ khác; danh sách phase: `backend/PHASE_REGISTRY.md`) ở thư mục gốc `backend/`, xem `backend/README.md` |
| DECISIONS, ARCHITECTURE, DESIGN_SYSTEM, PROGRESS, CHANGELOG | Quyết định kỹ thuật, kiến trúc, tiến độ |
