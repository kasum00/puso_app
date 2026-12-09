# Phase 34 — Căng thẳng & Tránh chất có hại tự khai (báo cáo)

> Tiếp nối `018cc3c` (Phase 33). **Chỉ phần mềm, dữ liệu tự khai, NHẠY CẢM.** Không cảm biến, không AI, không chẩn đoán/suy luận lâm sàng, không điểm/ngưỡng/khuyến nghị về căng thẳng hay chất. Phase 23 vẫn hoãn; mọi chặn production cũ giữ nguyên (`RELEASE_READINESS.md`). Chưa push/deploy.

## 1. Đã làm
- **Migration #19** `20261215000000_lifestyle_sensitive`: scope `lifestyle_sensitive` (nới 3 CHECK scope → 12 scope) và kind mới `stress_checkin`, `relaxation`, `substance_log` với ràng buộc cặp pillar/kind. Không bảng mới, không operation mới (vẫn 133).
- **Phân quyền (BD-101):** `lifestyle_sensitive` không nằm trong preset nào (kể cả `full`); `lifestyle` không mở stress/substances. Tài nguyên `lifestyle_sensitive_entry` (`granteeWrite=false`): chỉ chính chủ ghi/sửa/xóa. Đọc bởi người khác ghi audit `data.lifestyle_sensitive_entry.read` (không chứa giá trị); log redact thêm các trường nhạy cảm.
- **Chống lộ gián tiếp:** người xem chỉ có `lifestyle` thấy hai trụ cột này ở `overview` **giống hệt trụ cột chưa phát hành** (`not_available`, không đếm/ngày/nguồn, bất kể chủ có dữ liệu hay không); danh sách không lọc pillar loại chúng; theo pillar/tóm tắt ⇒ 403. Nội dung không xuất hiện ở hồ sơ gia đình, thông báo, grants/consents, đo lường, health-profile, audit.
- **Căng thẳng/tâm trạng** (thang 1–5 do người dùng chọn, 8 nhãn tác nhân, ghi chú), **thư giãn** (7 loại, 1–240 phút), **chất có hại** (`tobacco|vaping|alcohol|passive_smoke`, số lần/đơn vị người dùng tự nhập 0–99, **không quy đổi**). Thiếu ≠ 0: không khai = `null`/vắng; 0 chỉ khi người dùng nhập 0. Tóm tắt chỉ đếm/tổng/trung bình (chất chưa từng khai **vắng mặt**).
- **Lịch sử, sửa, xóa:** `PATCH` sửa mọi trường mô tả (null xóa trường tùy chọn; check-in phải còn ≥1 mục; ngày bản ghi chất không đổi), xóa mềm. Giới hạn 20/trụ cột/ngày giữ nguyên (đã rà soát).
- **Frontend:** L1 (hai thẻ "Riêng tư"), L2 (tóm tắt, lịch sử, Sửa/Xóa, banner riêng tư), L3 (form căng thẳng & tâm trạng, thư giãn, chất có hại; `?edit=`); scope mới ở 12c/21a (mô tả riêng, không trong "Toàn bộ"); service `addStress/addRelaxation/addSubstance`; icon font cắt lại (`lock`). Không màn mới (registry 75 giữ nguyên).
- **Sửa test flaky `access-flow.spec`:** bỏ khớp chuỗi con `172|A+|…` trên dump JSON (trùng ngẫu nhiên với UUID) bằng kiểm tra cấu trúc: không giá trị hồ sơ nào trong lá của audit rows, đúng bộ khóa `details`. Độ phủ bảo mật không giảm (còn chặt hơn: kiểm tra khóa).

## 2. Không làm (cố ý) / sai khác
- **Check-in tuần L4 và `lifestyle_instruments`:** hoãn — cần từ ngữ đã duyệt (BD-99); nhãn thang/tác nhân/loại thư giãn hiện là **bản nháp** chờ clinical owner. Không có văn bản lâm sàng, cảnh báo hay khuyến nghị nào.
- **"Ngày bỏ" thuốc, mục tiêu/nhắc nhở (Phase 36), kết nối xã hội (35), giao diện người thân (37).** Người xem chỉ có `lifestyle_sensitive` (không `lifestyle`) đọc theo pillar; overview/danh sách chung vẫn cần `lifestyle`.

## 3. Kiểm chứng
- Integration `phase34.spec.ts` (19): consent (3 loại), kiểm tra đầu vào (30 mẫu sai), DB từ chối cặp sai/`device`, không số đo, idempotency, giới hạn 20, tóm tắt (no_data, trung bình, 0 ≠ vắng, cộng trong ngày, cửa sổ, xóa), sửa/xóa, ma trận quyền (`lifestyle` đơn thuần 403, overview ẩn giống hệt khi có/không dữ liệu, preset `full`, chỉ `lifestyle_sensitive`, cả hai, audit không nội dung, người lạ 404, thu hồi/rút `family_sharing` tức thì), lộ gián tiếp.
- Vitest +3 (căng thẳng, chất có hại, sửa qua `?edit=`); E2E thật `phase34.spec.ts`: đồng thuận → ghi 3 loại → tổng hợp → sửa → tải lại → xác nhận API (`self_report`, không số đo) → xóa.

## 4. Kết quả cổng chất lượng
- Backend: lint, typecheck, build, `prisma validate`, `db:status`, `db:immutable`, `db:drift` — **đạt**. Unit **230/230**. Integration **36 suite / 602 test đạt** (chạy độc lập sau khi dọn tiến trình thừa; có `phase34.spec.ts` 19).
- Frontend: lint, typecheck, build, vitest **169/169**, E2E mock **11/11**, E2E thật **17/17** (gồm `phase33`, `phase34`).
- `npm audit --omit=dev` (frontend, backend): 0. Gitleaks (src, docs, e2e-real, backend/src, backend/test, backend/prisma): sạch.
- **Bỏ qua, nói rõ:** Trivy không chạy lại (không đổi Dockerfile/phụ thuộc) — kết quả Phase 31 giữ nguyên, CVE OS chưa vá vẫn chặn production.
- **Sự cố môi trường/quy trình (không do code):** Docker Desktop tắt giữa chừng (khởi động lại); autovacuum chặn `DROP DATABASE` (thử lại, đạt ở lần 4); một lần chạy nền cũ còn sót chạy chồng lên lượt mới nên các kết quả trung gian bị nhiễu — kết quả tính ở trên là lượt chạy độc lập cuối cùng. Lượt E2E thật 17/17 chạy khi tiến trình thừa đó còn hoạt động (vẫn đạt). Lỗi thật đã sửa: regex `\b` hỏng trong test, kỳ vọng overview Phase 32, regex E2E quá rộng, vòng xóa E2E không chờ.
- Test cũ cập nhật vì hành vi cố ý đổi: số scope 11→12 (`access.spec`, `access-grants`), overview Phase 32 (stress/substances nay `no_data`), E2E Phase 32 (`social` làm ví dụ "chưa khả dụng"), dashboard vitest.
- Ảnh `docs/visual` do E2E sinh lại đã hoàn nguyên.

## 5. Chưa làm / không tuyên bố
Dữ liệu tự khai, chưa xác minh, không dùng cho đánh giá nguy cơ hay chẩn đoán. Văn bản đồng thuận `lifestyle_self_report` vẫn v0 nháp. Staging/production vẫn **chưa sẵn sàng** (pentest, tải lớn, CVE OS, hosting, pháp lý…).

## 6. Phạm vi chính xác Phase 35 (đề xuất, chờ duyệt)
**Kết nối xã hội + care-task/nudge** (`LIFESTYLE_MEDICINE_PLAN.md` §4–5, BD-97):
1. Trụ cột `social` (tự khai, thuộc `lifestyle_sensitive`): ghi nhận liên lạc/hoạt động cùng người thân bằng nhãn cố định do người dùng chọn; **không** suy luận cô đơn từ tin nhắn/danh bạ/vị trí/usage (có test tĩnh); thiếu ≠ 0; tóm tắt đếm.
2. `care_task`/nudge là **yêu cầu** của người thân gửi chủ dữ liệu (không ghi thay, BD-11/BD-46 vẫn mở): chủ hoàn thành/từ chối bằng lựa chọn cố định; nudge cần quan hệ active + `summary`, giới hạn 3/ngày/cặp, chủ tắt nhận được; chỉ trong ứng dụng (không SMS/push); consent `lifestyle_family_checkin` (v0 nháp).
3. Màn L5 (đích thông báo) và mở rộng 11, 12d, 22; nội dung thông báo **không** chứa giá trị nhạy cảm.
4. Check-in tuần L4/`lifestyle_instruments` vẫn chỉ vào khi clinical owner duyệt từ ngữ (BD-99).
5. Test: IDOR/riêng tư, giới hạn nudge, thu hồi tức thì, không rò qua thông báo/log/audit, E2E thật, gate đầy đủ; không cảm biến/AI/Phase 23.
