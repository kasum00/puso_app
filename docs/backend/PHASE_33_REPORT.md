# Phase 33 — Dinh dưỡng tự khai (báo cáo)

> Tiếp nối `8dcd437` (Phase 32). **Chỉ phần mềm, dữ liệu tự khai.** Không cảm biến, không AI/nhận diện món ăn, không ước tính calo/giá trị dinh dưỡng, không điểm/ngưỡng/khuyến nghị ăn uống. Phase 23 vẫn hoãn; mọi chặn production cũ giữ nguyên (`RELEASE_READINESS.md`). Chưa push/deploy.

## 1. Đã làm
- **Migration #18** `20261214000000_lifestyle_nutrition`: nới CHECK `kind` ∈ {`workout`,`sleep_diary`,`meal`,`diet_habit`} và ràng buộc cặp pillar/kind (nutrition ⇒ `meal`/`diet_habit`). Không bảng mới.
- **Backend** (module `lifestyle` có sẵn; **không thêm operation**, vẫn 133): `POST` nhận thêm `meal` và `diet_habit`; `PATCH` sửa mọi trường mô tả; `summary?pillar=nutrition`; `overview` tính nutrition là trụ cột đã phát hành. Dùng lại AccessPolicy, consent `lifestyle_self_report`, audit, idempotency, giới hạn ngày, đọc của người thân theo scope `lifestyle`.
- **Bữa ăn:** loại bữa, nhóm thực phẩm (9 nhãn cố định), mô tả ≤200, khẩu phần tương đối (ít/như thường lệ/nhiều), thời điểm. **Thói quen trong ngày:** số lần ăn rau / trái cây / đồ uống có đường / món mặn-chế biến sẵn (0–20).
- **Thiếu ≠ 0:** không khai = `null`/vắng mặt; 0 chỉ khi người dùng nhập 0. Tóm tắt (đếm/tổng): số bữa, số ngày có bữa, đếm theo loại bữa và nhóm, thói quen (`daysReported`, `total`, `daysNone`); mục chưa từng khai vắng mặt. Không có số đo `health_measurements` nào được tạo.
- **Frontend:** L1/L2/L3 mở rộng (không đổi thiết kế, không màn mới; registry 75 giữ nguyên): form Bữa ăn / Thói quen, tóm tắt, danh sách, nút **Sửa** (`?edit=`) và Xóa; service `addMeal`, `addHabit`, `updateEntry` (http thật; mock bộ nhớ tạm).
- **OpenAPI/tài liệu:** `LifestyleEntry`, `LifestyleSummary`, `LifestyleEntryCreate/Patch` (đồng bộ từ zod), BD-100, mapping, registry, plan, ma trận quyền, retention, handover.

## 2. Quyết định / sai khác (BD-100)
- **Ảnh bữa ăn: không làm** (ngoài phạm vi đã duyệt); hạ tầng upload bảo mật không dùng.
- **Giới hạn 20 lần ghi/trụ cột/ngày đã rà soát và giữ nguyên** (6 bữa + thói quen ≪ 20); có test xác nhận 409 `LIMIT_REACHED` ở nutrition và trụ cột khác không bị ảnh hưởng.
- Nhãn/khẩu phần là danh mục cố định, **từ ngữ cuối cùng cần clinical owner duyệt (BD-99)**; mục tiêu/nhắc nhở ăn uống để Phase 36.
- Dashboard vẫn chỉ cho hồ sơ của mình (giao diện người thân: Phase 37; API đã hỗ trợ).

## 3. Kiểm chứng (kết quả cổng: xem §4)
- Integration `phase33.spec.ts` (15 test): consent, kiểm tra đầu vào (nhãn lạ, rỗng, tương lai/quá cũ, trường `source`/`calories`, trùng nhóm, số đếm sai), DB từ chối cặp pillar/kind sai và `device`, không tạo số đo, idempotency (replay + body khác), giới hạn 20/ngày, tóm tắt (no_data, đếm, thói quen mới nhất theo ngày, 0 ≠ vắng, ngoài cửa sổ, xóa), sửa/xóa, quyền (người thân có scope đọc + audit, 403 ghi/sửa/xóa, người lạ 404, thu hồi tức thì, audit không chứa mô tả).
- Vitest `lifestyle.test.tsx` (+3): bữa ăn, thói quen (trống ≠ 0), sửa qua `?edit=`.
- E2E thật `phase33.spec.ts`: đồng thuận → ghi bữa ăn + thói quen → tổng hợp → sửa → tải lại → xác nhận qua API (`self_report`, không số đo) → xóa.

## 4. Kết quả cổng chất lượng
Chạy tuần tự, DB test tạo mới (`test:int:fresh`), không chạy song song:
- Backend: lint, typecheck, build, `prisma validate`, `db:status`, `db:immutable`, `db:drift` — **đạt**. Unit **230/230**. Integration **35 suite / 583 test đạt** (gồm `phase33.spec.ts` 15).
- Frontend: lint, typecheck, build, vitest **166/166**, E2E mock **11/11**, E2E thật **16/16** (gồm `phase33.spec.ts`).
- `npm audit --omit=dev` (frontend, backend): 0. Gitleaks (src, docs, e2e-real, backend/src, backend/test, backend/prisma): sạch.
- **Không chạy lại Trivy** (không đổi Dockerfile/phụ thuộc): kết quả Phase 31 giữ nguyên, CVE OS chưa vá vẫn chặn production.
- Test cũ cập nhật vì hành vi cố ý đổi: `phase32.spec` (overview: nutrition nay là `no_data` thay vì `not_available`), E2E thật Phase 32 (dùng trụ cột `stress` làm ví dụ "chưa khả dụng"), vitest dashboard (3 trụ cột chưa phát hành). Lần chạy đầu có 1 lỗi `access-flow.spec` do regex `172` trùng ngẫu nhiên với UUID (flake có sẵn, không liên quan Phase 33); chạy lại đạt toàn bộ.
- Ảnh tham chiếu `docs/visual` do E2E sinh lại đã hoàn nguyên (không commit).

## 5. Chưa làm / không tuyên bố
- Ảnh bữa ăn, calo/dinh dưỡng, nhận diện, mục tiêu/nhắc nhở, báo cáo ăn uống, giao diện người thân cho nutrition.
- Dữ liệu là tự khai, chưa xác minh; không dùng cho đánh giá nguy cơ. Staging/production vẫn **chưa sẵn sàng** (pentest, tải lớn, CVE OS, hosting, pháp lý…). Văn bản đồng thuận `lifestyle_self_report` vẫn là v0 nháp.

## 6. Phạm vi chính xác Phase 34 (đề xuất, chờ duyệt)
**Căng thẳng + Tránh chất có hại** (`LIFESTYLE_MEDICINE_PLAN.md` §5):
1. Scope mới `lifestyle_sensitive` (nới 3 CHECK scope như Phase 32; **không** vào preset nào; `lifestyle` không đủ để đọc dữ liệu nhạy cảm), cập nhật `SCOPES`/AccessPolicy/ma trận quyền.
2. Nhật ký **tự đánh giá căng thẳng** (thang 1 chạm) và **ghi nhận chất có hại** (nhãn cố định, riêng tư mặc định; không quy đổi đơn vị cồn, không điểm/ngưỡng — BD-98) trong `lifestyle_entries` (mở rộng `kind`, pillar `stress`/`substances`).
3. **Check-in tuần (L4)** tự nguyện, bỏ qua được; bảng `lifestyle_instruments` với `content_status` mặc định `draft` — tới khi clinical owner duyệt (BD-99) hiển thị "chưa khả dụng".
4. Tóm tắt tất định (đếm/phân bố lựa chọn người dùng đã chọn) cho hai trụ cột; thiếu ≠ 0; đọc của người thân yêu cầu `lifestyle_sensitive` + `family_sharing`, ghi audit.
5. Kiểm thử riêng tư nghiêm hơn (IDOR, không rò chất/căng thẳng qua thông báo/log/audit), OpenAPI, mapping, E2E thật, gate đầy đủ. Không suy diễn từ tin nhắn/danh bạ/vị trí; không cảm biến/AI.
