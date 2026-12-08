# Phase 32 — Lifestyle Medicine: nền tảng + Vận động + Giấc ngủ (báo cáo)

> Tiếp nối `69a12b2` (Phase 31) theo `LIFESTYLE_MEDICINE_PLAN.md` §7, sau khi chủ dự án duyệt BD-95…BD-99. **Chỉ phần mềm, dữ liệu tự khai.** Không cảm biến, không AI/LLM, không mô hình nguy cơ; Phase 23 vẫn hoãn; mọi chặn production cũ giữ nguyên (`RELEASE_READINESS.md`). Chưa push/deploy.

## 1. Đã làm
- **Migration #16** `20261213000000_lifestyle_foundation`: scope `lifestyle` (nới 3 CHECK scope), consent purpose `lifestyle_self_report` (v0 nháp), cho phép nhập tay `steps` và `active_minutes` (như `sleep_duration`), bảng `lifestyle_entries` (CHECK `source='self_report'`, `created_by = subject`, cặp pillar/kind hợp lệ, chỉ INSERT/UPDATE — không DELETE).
- **Module `lifestyle`** (6 operation, `x-implemented`): `GET /members/{id}/lifestyle/{overview,summary,entries}`, `POST …/entries` (Idempotency-Key), `PATCH|DELETE /lifestyle/entries/{id}`. Tổng số operation đã triển khai: 127 → **133**.
- **Một nguồn sự thật:** số bước/phút/thời gian ngủ ghi vào `health_measurements` (manual) qua `MeasurementsService.createManualIn/deleteManualIn` (tái dùng, trong **cùng giao dịch**); thẻ/nhật ký ở `lifestyle_entries`. Hoàn tác khi một phần lỗi; xóa mềm kéo theo xóa số đo.
- **Tóm tắt tất định:** số ngày có ghi, tổng bước/phút, số lần ghi, trung bình giờ ngủ/đêm và số lần thức giấc — chỉ phép tính trên dữ liệu người dùng nhập; trống ⇒ `no_data` (không số 0 bịa); không điểm/ngưỡng/nhãn. Nhãn nguồn `self_report`/`device` lấy từ `source` thật của số đo.
- **Quyền:** `RESOURCES.lifestyle_entry` (`granteeWrite=false`); `lifestyle` **không nằm trong preset nào** (`full` giữ 10 scope cũ); mọi đọc của người thân ghi audit; thu hồi/rút `family_sharing` có hiệu lực ngay.
- **Frontend:** nhóm service `lifestyle` (http thật; mock rỗng), 3 màn bổ sung **L1** dashboard 6 trụ cột, **L2** chi tiết trụ cột, **L3** ghi nhận (cổng đồng thuận) trong `EXTRA_SCREENS` (registry 75 màn giữ nguyên); thẻ lối vào ở 04/05; liên kết "Ghi nhận tự khai" ở 06d/06e (http); scope `lifestyle` ở 12c/21a; icon font được cắt lại.

## 2. Sai khác so với kế hoạch (BD-95/96, ghi ở BACKEND_DECISIONS)
- `PATCH` chỉ sửa trường mô tả; sửa số lượng = xóa và ghi lại. Dashboard Phase 32 chỉ cho hồ sơ của mình (API đã hỗ trợ đọc theo thành viên; giao diện người thân để Phase 37). `lifestyle_sensitive` chưa thêm (Phase 34). Giới hạn 20 lần ghi/trụ cột/ngày (chống lạm dụng, không phải ngưỡng lâm sàng).
- Người thân có scope `lifestyle` bị 403 khi ghi (khớp số đo), người lạ 404.

## 3. Kiểm chứng
Xem §4 (số liệu cổng đầy đủ). Test mới: `phase32.spec.ts` (18 — consent, một nguồn sự thật/không ghi đôi, nguyên tử, idempotency, DB từ chối `device` và ghi thay, giới hạn ngày, tóm tắt, cursor, patch/xóa mềm, ma trận quyền gồm audit, preset `full`, rút consent/thu hồi), `access.spec` cập nhật (11 scope, `full` loại `lifestyle`), `lifestyle.test.tsx` (6), E2E thật `phase32.spec.ts` (luồng UI → API: consent → ghi → tổng hợp → tải lại → số đo là `manual` → xóa).

## 4. Kết quả cổng chất lượng
Chạy tuần tự, DB test tạo mới (`test:int:fresh`), không chạy song song:
- Backend: lint, typecheck, build, `prisma validate`, `db:status`, `db:immutable`, `db:drift` (phát hiện và sửa: model Prisma thiếu FK/chỉ mục — migration `20261213000100` đưa chỉ mục về dạng thường) — **đạt**. Unit **230/230**. Integration **34 suite / 568 test đạt** (có `phase32.spec.ts` 18).
- Frontend: lint, typecheck, build, vitest **163/163**, E2E mock **11/11**, E2E thật **15/15** (gồm `phase32.spec.ts`).
- `npm audit --omit=dev` (frontend, backend): 0. Gitleaks (src, docs, e2e-real, backend/src, backend/test, backend/prisma): sạch.
- **Không chạy lại Trivy** (không đổi Dockerfile/phụ thuộc): kết quả Phase 31 giữ nguyên — OS CVE chưa vá (backend/migrate 17, risk-engine 47 HIGH) vẫn chặn production.
- Test cũ phải cập nhật vì hành vi cố ý đổi (không nới kiểm tra): số scope 10→11, danh sách consent purpose, metric cho nhập tay (`steps`, `active_minutes`), `scopes` trong hợp đồng OpenAPI; một lần chạy lỗi do hai lượt chạy integration chồng nhau và một lần do autovacuum chặn `DROP DATABASE` — đều chạy lại sạch, không do code.
- Ảnh tham chiếu `docs/visual` do E2E sinh lại đã hoàn nguyên (không commit); ảnh màn Sức khỏe/Trang chủ chưa cập nhật theo thẻ "Lối sống" mới.

## 5. Chưa làm / không tuyên bố
- Dinh dưỡng, căng thẳng, chất có hại, xã hội (Phase 33–35); care-task/nudge (Phase 35); mục tiêu/nhắc nhở theo trụ cột (36); báo cáo + giao diện người thân (37); QA tích hợp 6 trụ cột (38).
- Từ ngữ/nội dung cần clinical owner (BD-99), văn bản đồng thuận `lifestyle_self_report` (v0 nháp — chặn ở staging/production như L1), công thức điểm/đơn vị (BD-98): chưa có, **không** tạo.
- Mọi dữ liệu là tự khai, chưa từng được xác minh; không giá trị cảm biến; không dùng cho đánh giá nguy cơ. Staging/production vẫn **chưa sẵn sàng** (pentest, tải lớn, CVE OS, hosting, pháp lý…).
