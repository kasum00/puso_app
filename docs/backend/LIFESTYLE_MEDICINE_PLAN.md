# LIFESTYLE MEDICINE — Kế hoạch mở rộng (Phase 32–38)

> **Phase 32–38 đã triển khai/nghiệm thu cục bộ (xem `PHASE_32_REPORT.md`…`PHASE_38_REPORT.md`, `FINAL_ACCEPTANCE.md`). Phase 38 = tích hợp/QA/bàn giao, không tính năng mới.** Nguồn chuẩn: `PUSO_Hardware_BOM_IMU_Radar_Rev4.xlsx`, sheet `Lifestyle_Pillars` (6 trụ cột). Phase 23 vẫn **hoãn** (BD-50); mọi chặn production cũ giữ nguyên (`RELEASE_READINESS.md`). Các quyết định cần duyệt: BD-95…BD-99 (trạng thái **ĐỀ XUẤT**).

## 1. Nguyên tắc (từ yêu cầu sản phẩm + cột "Giới hạn" của sheet)
- **Chỉ phần mềm, dữ liệu tự khai** (nhập tay, check-in tự nguyện, mục tiêu, nhắc nhở, tóm tắt tất định). Mỗi bản ghi mang `source = 'self_report'`; giá trị suy ra từ cảm biến là loại **khác** và chưa tồn tại (DB từ chối `device` cho tới khi Phase 23 mở).
- **Không bịa:** không số đo/kết quả AI/ngưỡng lâm sàng/điểm sức khỏe/xác suất đột quỵ. Tóm tắt chỉ là **số đếm, tổng, trung bình, số ngày có ghi** — không nhãn "tốt/xấu", không so với dân số. "Điểm mẫu hình ăn uống tuần", "đơn vị cồn chuẩn hóa" của sheet **hoãn** tới khi clinical owner duyệt công thức (BD-98).
- **Không suy luận** cô đơn/căng thẳng/dùng chất từ liên lạc riêng tư, vị trí, mức dùng điện thoại; ứng dụng **không xin** quyền danh bạ/tin nhắn/vị trí/usage-access (có test tĩnh, §6).
- **Không ghi thay người khác** (BD-11 mở, BD-46): mọi bản ghi lối sống do chính chủ nhập. Người thân chỉ **đọc** (nếu được cấp scope) và **gửi lời nhắc/check-in** mà chủ dữ liệu tự chọn đáp.
- **Không xuất bản khuyến nghị lâm sàng chưa duyệt:** nội dung hướng dẫn đi qua `content_status` như `prevention_programs` (rỗng cho tới khi duyệt).

## 2. Truy vết `Lifestyle_Pillars` → năng lực hiện có (R = tái dùng, E = mở rộng, N = mới, D = hoãn)

| Trụ cột / yêu cầu trong sheet | Hiện có | Khoảng trống | Phase |
|---|---|---|---|
| **1 Dinh dưỡng** — bữa ăn, món, khẩu phần ước lượng, tần suất rau/quả, đồ mặn, đồ uống có đường, giờ ăn | — | N: `lifestyle_entries(kind=meal)`, nhật ký (món chọn từ danh mục cố định + ghi chú ngắn; khẩu phần = lựa chọn tương đối, không gam/kcal) | 33 |
| Ảnh bữa ăn + mô hình thị giác; điểm mẫu hình tuần; natri xét nghiệm | — | **D**: không CV/AI; điểm cần công thức duyệt (BD-98); ảnh không được tuyên bố định lượng natri/dầu/kcal | — |
| **2 Vận động** — bước, phút vận động, loại tập, thời gian đi bộ | `steps`, `active_minutes` (nguồn `watch` only), màn 06e, 71, rollup | E: cho phép `manual` ở 2 metric (migration dữ liệu tham chiếu); N: thẻ loại tập (`workout`) | 32 |
| Cadence, sedentary bout, cường độ theo HR, phát hiện ngã | SOS/alerts khung | **D**: cần IMU/PPG (Phase 23) | — |
| **3 Giấc ngủ** — giờ ngủ/dậy, tổng thời gian, đều đặn, thức giấc (nhật ký) | `sleep_duration` cho phép `manual`, màn 06d | E: N `sleep_diary` (giờ ngủ/dậy, số lần thức, ghi chú ngắn) liên kết tới số đo | 32 |
| HR/HRV/RR/SpO₂/nhiệt độ da ban đêm, suy luận ngủ, cờ giảm SpO₂ | metric có sẵn (nguồn `watch`) | **D**: Phase 23; không chẩn đoán OSA, không giai đoạn ngủ | — |
| **4 Căng thẳng** — tự đánh giá, bối cảnh/tác nhân, khoảnh khắc hồi phục | `stress_index` (watch only — **không dùng**: tránh trộn tự khai với chỉ số cảm biến) | N: `stress_selfrating` (thang 1 chạm, từ ngữ chờ duyệt), `trigger_tags` cố định, check-in tuần | 34 |
| HRV/EDA làm proxy căng thẳng, so với baseline cá nhân | — | **D**: cảm biến; sheet ghi rõ không phải đo trực tiếp | — |
| **5 Tránh chất có hại** — hút thuốc, vape, khói thuốc thụ động, rượu (số lần/lượng), ngày bỏ | — | N: `substance_log` (có/không + số lượng người dùng tự nhập, không quy đổi đơn vị), ngày bỏ do người dùng đặt; riêng tư mặc định | 34 |
| Tuân thủ thuốc | `medications`, `dose_events`, màn 66–68 | R: hiển thị lại trên dashboard, không thay đổi | 37 |
| PM2.5 nhà / API môi trường | — | **D**: dịch vụ ngoài/cảm biến | — |
| **6 Kết nối xã hội** — tần suất liên lạc do người dùng chọn, hoạt động ý nghĩa, hỗ trợ cảm nhận, hoàn thành check-in gia đình | Quan hệ, mời, quyền (21), thông báo (24), màn 11/12d | N: `social_checkin` tự khai (câu hỏi ngắn theo `lifestyle_instruments`, rỗng tới khi duyệt); **hoàn thiện care-task + nudge** thành check-in tự nguyện (§4) | 35 |
| Suy ra cô đơn từ dùng điện thoại/đọc tin nhắn | — | **CẤM** (không bao giờ) | — |
| Mục tiêu, nhắc nhở, tóm tắt tuần (xuyên suốt) | `health_goals`, `goal_check_ins`, chương trình, màn 16–17, thông báo | E: mục tiêu gắn trụ cột; N: `lifestyle_reminders` (chỉ trong ứng dụng) | 36 |
| Báo cáo | `health_reports`, 72/73 | E: mục "Lối sống" tự khai, gắn nhãn nguồn | 37 |

## 3. Thiết kế

**Backend** — module mới `lifestyle` + mở rộng module có sẵn (không tạo hạ tầng mới):
- Tái dùng: `AccessPolicy` (đăng ký tài nguyên mới, mặc định từ chối), `consent` (purpose mới), `audit`, `notifications` (template theo id, không lưu văn bản tự do/giá trị sức khỏe), `access/family` (care-task/nudge), `health-data` (số đo thủ công, rollup), `programs/goals`, `reports`, outbox/worker, idempotency, rate limit, quota.
- Bảng đề xuất: `lifestyle_entries` (subject, pillar, kind, local_date, time_zone, `data jsonb` kiểm bằng zod theo `kind`, `source` CHECK = `self_report`, `measurement_id` nullable, soft-delete); `lifestyle_reminders`; `care_tasks`; `lifestyle_instruments` (nội dung câu hỏi + `content_status`, **không seed**). Số đo định lượng (bước, phút, giờ ngủ) vào `health_measurements` qua dịch vụ hiện có trong **cùng một giao dịch**; thẻ/nhật ký đi vào `lifestyle_entries` — **một nguồn sự thật** cho mỗi giá trị (không ghi đôi).
- API (dự kiến ≈ 14 operation mới, thêm vào OpenAPI với `x-implemented`): `/lifestyle/overview`, `/lifestyle/entries` (CRUD mềm), `/lifestyle/summary`, `/lifestyle/reminders`, `/care-tasks` (đã có trong OpenAPI, chưa triển khai), `/members/{id}/nudges` (đã có), `/care-tasks/{id}/respond`.
- Tóm tắt tất định: phép đếm/tổng/trung bình trên dữ liệu thô, trả `not_available` khi không có dữ liệu; **không** lưu điểm.

**Dashboard hợp nhất** (`/lifestyle`, trong tab **Sức khỏe**, lối vào từ Trang chủ 04 và Sức khỏe 05): 6 thẻ trụ cột; mỗi thẻ có đúng một trong ba trạng thái trung thực — *Có dữ liệu* (đếm 7 ngày + lần ghi gần nhất + nhãn "Tự khai"), *Chưa có dữ liệu* (nút "Ghi nhận"), *Chưa khả dụng* (trụ cột chưa phát hành). Không vòng tròn điểm, không màu xanh/đỏ đánh giá. Người xem hồ sơ người thân chỉ thấy trụ cột nằm trong scope được cấp.

**Màn hình** — hiện 75; đề xuất thêm **6 route** (→ **81**), không trùng chức năng:

| # | Route | Mục đích | Phase |
|---|---|---|---|
| L1 | `/lifestyle` | Dashboard 6 trụ cột | 32 |
| L2 | `/lifestyle/:pillar` | Chi tiết trụ cột (1 route tham số, 6 biến thể; vận động/ngủ liên kết sang 06e/06d cho biểu đồ) | 32 |
| L3 | `/lifestyle/:pillar/log` | Form ghi nhận (trường theo trụ cột) | 32 |
| L4 | `/lifestyle/check-in` | Check-in tuần (căng thẳng 1 chạm + câu hỏi đã duyệt) | 34 |
| L5 | `/family/check-ins/:id` | ~~Người thân gửi → chủ dữ liệu đáp (đích của thông báo)~~ — **không làm ở Phase 35**: màn 12d có sẵn là đích (BD-102), tránh màn thừa | — |
| L6 | `/lifestyle/reminders` | Nhắc nhở theo trụ cột | 36 |

Mở rộng màn hiện có (không thiết kế lại): 04 (thẻ lối vào, mục việc chăm sóc), 05, 06d/06e (nhập tay + nhãn nguồn), 11 (nudge), 12c + 21a (scope mới), 12d (care-task — chuyển U→R), 16a/16b (mục tiêu theo trụ cột), 17 (chương trình), 22 (loại thông báo), 72/73 (mục lối sống), 71 (không đổi).

**Phân quyền & riêng tư** (BD-95):
- Scope mới: `lifestyle` (dinh dưỡng, vận động, giấc ngủ) và `lifestyle_sensitive` (căng thẳng, chất có hại, kết nối xã hội). **Không** preset nào chứa chúng; mặc định tắt; cấp rõ ràng từng người. Grant cũ không tự động mở rộng.
- Mặc định `lifestyle_sensitive` **không** vào: ngữ cảnh AI, báo cáo gia đình, thẻ y tế khẩn cấp, yêu cầu dữ liệu từ cơ sở (trừ khi chủ chọn tường minh), nội dung thông báo.
- Consent mới `lifestyle_self_report`, `lifestyle_family_checkin` (văn bản v0 = nháp, chặn ở staging/production như L1).
- Mọi đọc bởi người được cấp quyền đều ghi audit; thu hồi có hiệu lực ngay (cơ chế Phase 21).
- Lưu giữ: theo `RETENTION_POLICY.md`; **không** job xóa tự động mới; xóa thật chờ quyết định pháp lý (BD-94).

## 4. Hoàn thiện care-task & nudge qua Kết nối xã hội
Đóng khoảng trống BD-84/BD-11 **mà không mở ghi thay**: `care_task` là *yêu cầu* của người thân đối với chủ dữ liệu (đo huyết áp, uống thuốc, "gọi lại cho tôi", check-in); chỉ chủ dữ liệu hoàn thành/từ chối bằng lựa chọn **cố định** (không văn bản tự do ở V1). Nudge: cần quan hệ active + `summary`, giới hạn 3/ngày/cặp (AUTHORIZATION_MATRIX), chủ dữ liệu có thể tắt nhận. Không có SMS/push (kênh `not_supported`, thông báo trong ứng dụng). Hoàn thành check-in là **sự kiện do chủ chọn**, không suy ra gì về cảm xúc.

## 5. Lộ trình (ước lượng thô người-tuần cho 1 kỹ sư full-stack; hiệu chỉnh sau Phase 32)

| Phase | Nội dung | Phụ thuộc | Ước lượng |
|---|---|---|---|
| **32** | Nền tảng lối sống + **Vận động + Giấc ngủ** tự khai + dashboard (xem §7) | 31, BD-95…99 duyệt | 2.5 |
| 33 ✅ cục bộ | **Dinh dưỡng** (nhật ký bữa ăn, danh mục cố định, thói quen trong ngày, đếm) — BD-100 | 32 | 1.5 |
| 34 ✅ cục bộ | **Căng thẳng + Tránh chất có hại** (nhạy cảm, `lifestyle_sensitive`) — BD-101; check-in tuần L4/`lifestyle_instruments` **hoãn** chờ từ ngữ duyệt (BD-99) | 32; nội dung từ ngữ do clinical owner duyệt | 2 |
| 35 ✅ cục bộ | **Kết nối xã hội** + care-task/nudge (BD-11 phạm vi ghi: quyết định riêng) | 32, 34 | 2.5 |
| 36 ✅ cục bộ | Mục tiêu theo trụ cột + nhắc nhở trong ứng dụng + nội dung chương trình (chờ duyệt) | 32–35 | 1.5 |
| 37 ✅ cục bộ | Báo cáo lối sống + hoàn thiện dashboard + chia sẻ cho người thân theo scope | 32–36 | 1.5 |
| 38 | Tích hợp & QA toàn bộ: E2E thật 6 trụ cột, riêng tư/IDOR, thị giác/trợ năng, hiệu năng, cập nhật checklist phát hành | 32–37 | 2 |
| *(23)* | Giá trị từ cảm biến, CV, LLM, mô hình nguy cơ | **hoãn** | — |

Mỗi phase: DoD chung của `BACKEND_IMPLEMENTATION_PLAN.md` + gate đầy đủ (unit/integration trên DB mới, vitest, E2E mock + thật, audit, gitleaks, trivy) + cập nhật OpenAPI/mapping/tài liệu; commit cục bộ; **không** push/deploy.

Kiểm thử chấp nhận xuyên suốt (mỗi phase thêm phần của mình): (a) người ngoài/người thân không có scope ⇒ 404/403, kể cả `lifestyle` có mà `lifestyle_sensitive` không; (b) thu hồi quyền ⇒ mất truy cập ngay; (c) `source='device'` bị DB từ chối; (d) tóm tắt không có dữ liệu ⇒ `not_available`, không số 0 giả; (e) test tĩnh: frontend không dùng API danh bạ/tin nhắn/vị trí/usage; (f) thông báo/log không chứa giá trị lối sống (redaction); (g) ghi thay người khác bị chặn; (h) không văn bản lâm sàng nào hiển thị khi `content_status ≠ approved`.

## 6. Rủi ro & quyết định chờ duyệt
Xem BD-95…BD-99. Rủi ro chính: (1) *một nguồn sự thật* giữa `health_measurements` và `lifestyle_entries` — cần spike giao dịch ở Phase 32; (2) từ ngữ câu hỏi căng thẳng/xã hội/chất cần clinical owner (nếu chưa duyệt, tính năng giữ trạng thái "chưa khả dụng"); (3) dữ liệu nhạy cảm (chất, cô đơn) tăng bề mặt pháp lý (L1–L3 giữ nguyên, chặn staging/production); (4) 2 scope mới đụng UI quyền (12c/21a) và CHECK của `access_grants`.

## 7. Phase 32 — phạm vi chính xác (sau khi được duyệt)

**Trong phạm vi**
1. Migration #16: `lifestyle_entries` (+trigger `source='self_report'`, kiểm `kind` ∈ {`workout`,`sleep_diary`}), consent purpose `lifestyle_self_report` (v0 nháp), scope `lifestyle` (+ CHECK `access_grants`, `SCOPES`, `AccessPolicy`; **chưa** thêm `lifestyle_sensitive`), cho phép `manual` ở `steps`, `active_minutes`.
2. `LifestyleModule`: `GET /lifestyle/overview`, `GET/POST/PATCH/DELETE(mềm) /lifestyle/entries` (pillar `activity`/`sleep`, Idempotency-Key, quota/rate-limit sẵn có), `GET /lifestyle/summary`. Ghi số đo định lượng qua dịch vụ health-data trong cùng giao dịch. Audit, consent gate, truy cập chính chủ **hoặc** người có `lifestyle` (chỉ đọc).
3. Frontend: nhóm service `lifestyle` (http thật; mock chỉ ở chế độ mock), L1–L3 chỉ cho vận động/giấc ngủ (4 trụ cột còn lại: "Chưa khả dụng" trung thực), thẻ ở 04/05, nhãn "Tự khai" ở 06d/06e, mục `lifestyle` trong 12c/21a.
4. OpenAPI (+≈ 6 operation, `x-implemented`), mapping 75→78 màn, `BACKEND_DECISIONS`, `PHASE_32_REPORT.md`.

**Ngoài phạm vi:** dinh dưỡng, căng thẳng, chất có hại, xã hội, care-task/nudge, nhắc nhở, báo cáo, scope `lifestyle_sensitive`, mọi thứ cảm biến/AI/LLM/Phase 23.

**Tiêu chí chấp nhận:** §5 (a–h) cho phần của phase; vòng ghi → đọc → tóm tắt → xóa mềm đúng; số đo thủ công hiện ở 06d/06e và rollup có sẵn; không ghi đôi (test đếm bản ghi); gate đầy đủ xanh; checklist `RELEASE_READINESS.md` giữ nguyên các chặn production.
