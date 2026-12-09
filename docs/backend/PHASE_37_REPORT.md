# Phase 37 — Báo cáo lối sống và chia sẻ cho người thân (cục bộ)

Tiếp từ `d4f5978` (Phase 36). Chỉ phần mềm; chỉ số liệu người dùng tự khai; không cảm biến, AI, điểm, ngưỡng lâm sàng hay khuyến nghị. Quyết định: **BD-104**. Không migration mới, không operation mới (`x-implemented` vẫn 147/154).

## Đã làm
- **Báo cáo lối sống dùng lại hạ tầng BD-66** (`ReportBuilder`, snapshot `health_reports`, liên kết chia sẻ): hai mục mới, **chỉ có khi được yêu cầu** (`sections`), mặc định vẫn 5 mục cũ.
  - `lifestyle` = dinh dưỡng, vận động, giấc ngủ (scope `lifestyle`); `lifestyle_sensitive` = căng thẳng, chất có hại, xã hội (scope `lifestyle_sensitive`). Hai nhóm tách hẳn: không có tổng gộp, `lifestyle` không mở trụ cột riêng tư.
  - Số liệu = cùng `summarize()` với màn hình và mục tiêu, trong kỳ theo múi giờ chủ dữ liệu, ngày đầu/cuối tính trọn. Mỗi trụ cột có `daysWithData`/`daysInPeriod`, nhãn nguồn `self_report`; trụ cột chưa khai là `no_data` (không có số), số 0 chỉ khi người dùng nhập 0.
  - Mục tiêu: số **tính** cho kỳ hiện tại tách khỏi `confirmedByUser` (chỉ khi chính người dùng đánh dấu đã đạt); mục tiêu lưu trữ không có trong báo cáo.
- **Quyền/consent kiểm lại mỗi lần đọc:** báo cáo trực tiếp và mọi lần đọc snapshot đi qua `AccessPolicy` từng (thành viên, mục); thu hồi scope có hiệu lực ngay cả với snapshot đã tạo. Đọc nhóm riêng tư ghi audit `data.lifestyle_sensitive_entry.read`; người lạ: `memberIds` ⇒ 422, snapshot người khác ⇒ 404.
- **Liên kết:** không bao giờ có `lifestyle_sensitive` và không hé lộ nó tồn tại (`excluded` bị lọc); `lifestyle` chỉ hiện khi chủ còn đồng ý `lifestyle_self_report` ở **mỗi lần xem**; tạo liên kết khi hết đồng ý ⇒ 403 `CONSENT_REQUIRED`. Audit chỉ có số lượng, không trụ cột/giá trị/token; không có thông báo nào về báo cáo.
- **Tham số báo cáo trực tiếp:** `sections`, `memberIds`, `days` (N ngày gần nhất theo ngày địa phương của người dùng; sửa lỗi lệch ngày UTC cho mục lối sống).
- **Giao diện:** màn mới L7 `/lifestyle/report` (kỳ 7/14/30 ngày, `?member=` cho người thân, tạo liên kết 7 ngày); dashboard L1 thêm số đếm mục tiêu ("đã đạt" tách riêng, không điểm), dòng thuốc hiển thị lại số liệu sẵn có ("chưa có liều" ≠ 0%) và lối vào báo cáo; hồ sơ người thân có lối vào báo cáo khi có scope. Việc nhờ người thân (BD-102) giữ nguyên.

## Bằng chứng (lượt gate cuối, DB tạo mới, chạy tuần tự)
| Bộ | Kết quả |
|---|---|
| Backend lint / tsc / build / `prisma validate` / `db:status` / `db:immutable` (20 migration cũ nguyên vẹn) / `db:drift` / `openapi:sync` | đạt (21 migration đã commit nguyên vẹn, không drift) |
| Backend unit | 243/243 (11 suite) |
| Backend integration (`test:int:fresh`) | **645/646 (39 suite) — 1 lỗi KHÔNG liên quan, xem bên dưới** — 9 test mới `phase37.spec.ts`: độ chính xác & nhãn nguồn, biên ngày, thiếu ≠ 0, mục tiêu tính ≠ xác nhận, lọc nhạy cảm theo scope, truy cập chéo người dùng, thu hồi với snapshot, liên kết + consent, audit/metadata |
| Frontend lint / tsc / build | đạt |
| Vitest | 185/185 (10 file) (thêm L7, dashboard, người thân chưa chia sẻ, `figureLines`, adapter HTTP) |
| E2E mock | 11/11 |
| E2E thật (2 người dùng + đổi quyền, backend + DB thật) | **22/22** — `phase37.spec.ts`: chủ xem 6 trụ cột → người thân không quyền (403) → chỉ `lifestyle` (không có trụ cột riêng tư, không lộ chữ) → cả hai scope → thu hồi (snapshot cũ không né quyền) → liên kết không có trụ cột riêng tư → rút đồng ý thì liên kết trống |
| `npm audit --omit=dev` | 0 lỗ hổng (cả hai) |
| Gitleaks (src, backend/src, backend/test, docs, e2e-real) | không phát hiện rò rỉ (5 thư mục) |

`PUSO_PHASE_22_REVIEW.zip` (chưa theo dõi) không đưa vào commit.

## Lỗi còn lại (không liên quan Phase 37, chưa sửa)
`phase35.spec.ts › social connection … summary` thất bại **chỉ khi chạy lúc 01:51 giờ Việt Nam**: test ghi các mục "2–3 giờ trước" và kỳ vọng cùng một ngày địa phương, nên vượt nửa đêm thì `daysWithData7d` là 2 thay vì 1. Test này đã đạt ở các lượt chạy trước (ban ngày) và không dùng mã Phase 37; chưa chạy lại vì phải chờ qua giờ nhạy cảm. Nên sửa test (neo giờ ghi trong cùng ngày) ở Phase 38.

## Môi trường / bỏ qua
- Docker Desktop phải chạy; `global-setup` đôi khi lỗi thoáng qua "permission denied to terminate process" — chạy lại.
- Chưa làm lại ảnh tham chiếu thị giác `docs/visual`; chưa kiểm thị giác/trợ năng riêng cho L7 (thuộc Phase 38).

## Giới hạn & chặn còn lại
- Giữ nguyên mọi chặn production (hosting BD-15, PITR thật, SMS/push thật, pháp lý, Phase 23 thiết bị), BD-11 (ghi thay) vẫn mở, check-in tuần L4 / `lifestyle_instruments` vẫn hoãn, từ ngữ/nhãn là bản nháp (BD-99); nội dung chương trình chưa duyệt vẫn "chưa khả dụng".
- Báo cáo lối sống chưa có xuất PDF/CSV, chưa chia sẻ liên kết cho một người thân/nhà cung cấp cụ thể, chưa có điểm tuần hay tóm tắt tự sinh (cố ý).
- Snapshot bất biến vẫn nằm trong bảng sau khi rút quyền/consent (chỉ không còn hiển thị); **chưa có job xóa snapshot theo tuổi** — chờ quyết định lưu giữ.
- Tiến độ mục tiêu chỉ cho kỳ hiện tại; số liệu báo cáo "tuần gần nhất so với tuần trước" chưa có (và không có so sánh/xu hướng).
- Liên kết từ giao diện chụp 30 ngày theo ngày địa phương của trình duyệt (trùng múi giờ tài khoản trong thực tế; chưa kiểm khi lệch múi giờ).

## Phase 38 — phạm vi chính xác (chưa bắt đầu)
Tích hợp & QA toàn bộ (kế hoạch `LIFESTYLE_MEDICINE_PLAN.md`): E2E thật cho cả 6 trụ cột xuyên suốt (ghi → mục tiêu → nhắc → báo cáo → người thân), kiểm riêng tư/IDOR toàn bộ endpoint lối sống (kể cả báo cáo, liên kết, nhắc nhở, nhờ người thân), kiểm thị giác và trợ năng (L1–L7, hồ sơ người thân), hiệu năng báo cáo/tóm tắt trên dữ liệu lớn, và cập nhật checklist phát hành (`RELEASE_READINESS.md`). Không tính năng mới, không điểm, không AI, không thiết bị.
