# Phase 38 — Tích hợp cuối, QA và bàn giao (CỤC BỘ)

Tiếp từ `5e00216` (Phase 37). **Không tính năng mới**, không phần cứng/AI/công cụ lâm sàng/nội dung lâm sàng chưa duyệt, không triển khai, không push. Kết luận: **NGHIỆM THU CỤC BỘ — đạt. STAGING và PRODUCTION — chưa đạt** (xem `RELEASE_READINESS.md`; mọi chặn cũ giữ nguyên, kể cả Phase 23 và L4).

## 1. Tiền kiểm
- **Lỗi phụ thuộc giờ của `phase35.spec.ts` (cùng họ ở phase32/33/34):** gốc là test dùng giờ thật gần nửa đêm VN. Thêm `pinDate()` (`health-helpers.ts`) ghim **chỉ `Date`** vào quá khứ 2026-12-08T08:00Z; các timer thật giữ nguyên. `uniquePhone()` dùng đồng hồ thật để không trùng số. SQL seed giới hạn dùng ngày ghim. Care-task trần theo ngày **không ghim** (so với `now()` của DB).
- **Biên nửa đêm / tuần / múi giờ** (`phase38.spec.ts`, đồng hồ ghim 00:00:30 VN): cùng hai thời điểm là hai ngày ở VN, một ngày ở Los Angeles — trong danh sách, tóm tắt, tổng quan, báo cáo 1 ngày; mục tiêu ngày/tuần chuyển kỳ đúng lúc nửa đêm của chính người dùng; mục "tương lai" (+3 giờ) bị 422; đổi múi giờ tài khoản không viết lại ngày đã ghi.
- **Tiến trình/DB:** không còn tiến trình test treo; mọi bước chạy **tuần tự** trên `puso_test` tạo mới. Một lần Docker Desktop tự tắt giữa gate (DB không kết nối) làm hỏng 2 bước — **không phải lỗi code**; bật lại và chạy lại đúng hai bước đó.

## 2. Phát hiện và sửa (chỉ lỗi đã xác nhận)
| # | Phát hiện | Xử lý |
|---|---|---|
| 1 | **`Retry-After` của trần Phase 35 sai**: không phải số giây thật tới nửa đêm VN. | `untilNextDay()` tính tới 00:00 Asia/Ho_Chi_Minh kế tiếp; test: 23:30 ⇒ 1800 s, 23:59:30 ⇒ 30 s, header = `retryAfter` trong body, sau nửa đêm trần reset. |
| 2 | **Log pino chưa che trường lối sống** (`relaxationMinutes`, `socialMinutes`, `steps`, `activeMinutes`, `foodGroups`, `description`, `relaxationType`). | Thêm vào `REDACT_PATHS`; mở rộng unit test che log. |
| 3 | **Test chập chờn do UUID ngẫu nhiên chứa "bad"** (`phase32`, `phase36`: kiểm không có chữ `bad/good/score` trên JSON có UUID). Gate đầu thất bại 1/657 vì lý do này. | Bỏ UUID khỏi chuỗi trước khi so; **ý nghĩa kiểm tra không đổi**. |
| 4 | Giao diện: nút thang 1–5 (căng thẳng) rộng 40–43 px (<44). | `min-w-[48px]` cho chip. |
| 5 | Giao diện: tiêu đề nhảy cấp h1→h3 (trạng thái rỗng dùng chung, "Đặt mục tiêu", "Thói quen trong ngày"). | Đổi sang `h2` (trạng thái rỗng sửa ở `States.tsx` nên đúng cho mọi màn dùng chung). |
| 6 | Sao lưu `ops:backup/verify` chưa đếm bảng lối sống/chăm sóc. | Thêm `lifestyle_entries/goals/reminders`, `care_tasks`, `care_nudges` (14 bảng được đối chiếu khi `verify`). |

**Giới hạn đã biết, ghi nhận không sửa:** người thân đã có quan hệ nhưng **chưa được cấp quyền** nhận **403** với id thật và 404 với id ngẫu nhiên (BD-10: 403 để hiện nút "xin quyền") — có thể dò id UUID, nhưng không lộ nội dung. Người lạ nhận cùng 404 cho cả hai; các route nhắc nhở (chỉ chủ) luôn 404 cho người khác.

## 3. Kiểm thử chức năng (E2E thật, 2 người dùng, backend + DB thật)
`e2e-real/phase38.spec.ts` (54 s): đồng ý trước khi ghi → 6 trụ cột qua form thật → xóa một ghi nhận (trụ cột về "chưa ghi nhận", không thành 0) → mục tiêu (tính tự động; giới hạn có **0 tự khai ⇒ "trong giới hạn"**; "đã đạt" chỉ khi **chính người dùng đánh dấu**) → nhắc nhở → báo cáo (nhãn nguồn "Tự khai", thiếu ≠ 0, tính ≠ xác nhận) → quan hệ gia đình, cấp scope từng bước (không scope 403; `lifestyle` thấy 3 trụ cột và **không có chữ nào về trụ cột riêng tư**; thêm `lifestyle_sensitive` thấy đủ) → việc nhờ + nhắc trong ứng dụng (không ghi số đo) → thu hồi: đọc 403 ngay, snapshot không vượt quyền → liên kết 7 ngày không chứa trụ cột riêng tư và trống khi chủ rút đồng ý.

## 4. Bảo mật / riêng tư
- **Ma trận quyền hợp nhất** (`phase38.spec.ts`, 7 tác nhân × mọi endpoint lối sống): vô danh, người lạ, có quan hệ không scope, `lifestyle`, `lifestyle_sensitive`, cả hai, đã thu hồi. Đọc: nội dung nhạy cảm chỉ tới `lifestyle_sensitive`; tổng quan của người chỉ có `lifestyle` cho trụ cột riêng tư là `not_available` không số đếm; ghi/sửa/xóa: chỉ chủ; id không đổi trạng thái sau khi bị thử.
- Gián tiếp: thông báo nhắc trụ cột nhạy cảm không nêu tên trụ cột; nudge/việc nhờ không mang số đo; audit không có văn bản tự do (test từ Phase 34–36); E2E Phase 38 kiểm thêm hộp thông báo của chủ sau cả luồng không chứa chữ về căng thẳng/chất có hại.
- Nhắc nhở: idempotent (3 lần chạy song song ⇒ 1 thông báo), phục hồi khi worker tắt (>3 giờ trễ thì bỏ qua, nhảy sang lần tương lai, không dồn), hủy/tắt/rút đồng ý ⇒ không gửi, đổi múi giờ dời lịch, tài khoản bị khóa không nhận (Phase 36; chạy lại trong gate).
- **Quét:** `npm audit --omit=dev` = 0 (frontend, backend). `npm audit` đầy đủ: moderate ở devDependencies (jest → glob/minimatch; chỉ công cụ test, không có trong image) — **chưa sửa** (cần Jest 30.4 phá vỡ tương thích). **Gitleaks**: không rò rỉ (src, docs, e2e-real, risk-engine, backend/src|scripts|prisma|test, scripts, .github). **Trivy** (images dựng mới `p38`, CSDL từ mirror `public.ecr.aws/aquasecurity/trivy-db:2` vì `ghcr.io` không tải được; chỉ quét lỗ hổng, HIGH/CRITICAL):
  | Image | Tất cả | Đã có bản vá |
  |---|---|---|
  | backend | 19 (18 HIGH, 1 CRITICAL) | **10 HIGH** |
  | migrate | 19 (18 HIGH, 1 CRITICAL) | **10 HIGH** |
  | risk-engine | 49 HIGH | **2 HIGH** |
  **Khác Phase 31 (khi đó "có bản vá" = 0):** nay có bản vá cho gói hệ điều hành — backend/migrate: `libc6`/`libc-bin` 2.36-9+deb12u14 → u15 và nhóm `util-linux` (`bsdutils`, `libblkid1`, `libmount1`, `libsmartcols1`, `libuuid1`, `mount`, `util-linux`, `util-linux-extra`) 2.38.1-5+deb12u3 → u4; risk-engine: `libc6`/`libc-bin` 2.41-12+deb13u5 → u6 (CVE-2026-136270). Nguyên nhân: CSDL lỗ hổng cập nhật sau ảnh nền đã dùng. **KHÔNG SỬA** (đổi/làm mới ảnh nền là quyết định riêng, đã nằm trong chặn production): cách xử lý là dựng lại image với bản vá (`apt-get upgrade`/ảnh nền mới) rồi quét lại. Số CVE chưa có bản vá còn lại không triệt tiêu. **Vẫn chặn production.**

## 5. Giao diện và trợ năng
Kiểm L1, L2 (mỗi trụ cột), L3, L6, L7 và chi tiết người thân (12) ở 390×844, 320×568 chữ rất lớn, chế độ đơn giản, tương phản cao, các cỡ 320–1440 (`scripts/visual-audit.mjs`, thêm job `simple390`/`hc390` và màn ngoài registry qua `--only`): **0 lỗi tràn/ra ngoài viewport/dưới thanh điều hướng, 0 lỗi console, 0 màn "đang triển khai"**. Đo riêng (đích chạm ≥44 px, tên truy cập, h1 duy nhất/không nhảy cấp, tương phản WCAG AA, `lang=vi`, chữ Anh/giá trị thô) ở 5 chế độ × 9 màn: sau sửa **chỉ còn** liên kết "Bỏ qua điều hướng" 1×1 px (ẩn cho tới khi focus — đúng thiết kế). Ảnh tham chiếu: `docs/visual/phase38/`. Vitest 185/185.

## 6. Hiệu năng (`test/integration/phase38-perf.spec.ts`; một máy dev, Docker Desktop, **dữ liệu tổng hợp**, không phải cam kết dịch vụ)
Khối lượng: 1 người, **630 ghi nhận** (90 ngày × hoạt động qua API + 540 căng thẳng seed SQL), 3 mục tiêu; worker: 25 người × 20 nhắc = **500 nhắc đến hạn**.
| Thao tác | n | p50 | p95 |
|---|---|---|---|
| Ghi nhận (API, + số đo) | 90 | 70–95 ms | 139–158 ms |
| Danh sách (50) | 15 | ~19 ms | ~35 ms |
| Tóm tắt 7 ngày / 28 ngày | 15 | 14–16 ms | 18–37 ms |
| Tổng quan 6 trụ cột | 15 | ~21 ms | ~28–31 ms |
| Mục tiêu (tiến độ tính trực tiếp) | 15 | ~19 ms | 25–30 ms |
| Báo cáo 28 ngày (cả 2 mục lối sống) | 15 | 38–40 ms | 47–55 ms |
| Worker nhắc: 500 nhắc, lô 200 (3 lô) | 1 | — | 3,1 s tổng (6,2 ms/nhắc); chạy lại: gửi 0 |
(2 lượt chạy cho kết quả cùng bậc. Chưa đo tải đồng thời nhiều người dùng và chưa đo tải thật — vẫn chặn production.)

## 7. Vận hành
- **Sao lưu/khôi phục**: diễn tập thật `ops:backup` → `ops:verify` đạt (**14 bảng** đối chiếu, gồm 5 bảng lối sống/chăm sóc; DB + object tạm đã xóa sau khi kiểm). `pg_dump` sao lưu cả DB nên bảng lối sống đã nằm trong bản sao từ Phase 32; trước Phase 38 chỉ **đối chiếu số hàng** chưa phủ.
- **Giám sát**: worker nhắc nhở dùng hạ tầng `/internal/ops-status` và `queue-stats` hiện có; **chưa có cảnh báo riêng** cho "nhắc đến hạn quá lâu" (backlog; xem `FINAL_ACCEPTANCE.md`).
- **Lưu giữ**: **không bật xóa dữ liệu không hồi phục** (chưa có chính sách được duyệt, BD-33). Ghi nhận lối sống, mục tiêu lưu trữ, nhắc nhở, snapshot báo cáo, việc nhờ và nudge chưa có job xóa theo tuổi.

## 8. Cổng chất lượng cuối (tuần tự, DB tạo mới)
| Bộ | Kết quả |
|---|---|
| Backend typecheck / lint / build / `openapi:sync` | đạt |
| Backend unit | **243/243** |
| Backend integration (`test:int:fresh`) | **657 test / 41 suite** (Phase 37: 646/39; thêm `phase38` 10 và `phase38-perf` 1). Lần chạy đầy đủ: 656/657 — **1 lỗi là test chập chờn UUID (phát hiện 3, §2)**; sau sửa chạy lại `phase32`+`phase36`: 35/35. Không chạy lại toàn bộ lần hai. |
| Frontend typecheck / lint / build / vitest | đạt / **185/185** |
| E2E mock | **11/11** |
| E2E thật | **23/23** (có `phase38`) |
| Bỏ qua / chưa làm | `db:immutable`, `db:drift`, `prisma validate`, `db:status` **không chạy lại** (Phase 38 không có migration; 21 migration không đổi). Không có CI từ xa. Trivy chỉ quét lỗ hổng (không quét cấu hình/bí mật trong image). Không kiểm bằng trình đọc màn hình thật (chỉ các kiểm tra tự động ở §5). |

## 9. Giới hạn còn lại
Xem `FINAL_ACCEPTANCE.md` (checklist + backlog) và `RELEASE_READINESS.md`. Ngoài ra: dò id UUID bởi người có quan hệ không scope (§2); snapshot bất biến chưa có job xóa; chưa đo tải nhiều người dùng; hai ngưỡng thời gian của nhắc (trễ 3 giờ, trần 3/ngày) là mặc định sản phẩm chưa duyệt; nhãn/từ ngữ lối sống vẫn là bản nháp (BD-99).
