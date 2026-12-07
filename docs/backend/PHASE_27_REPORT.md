# PHASE 27 — AI Assistant & Insights — Báo cáo

**Trạng thái:** 🟡 xong **cục bộ có giới hạn**, **chưa sẵn sàng production**. Commit cục bộ trên `602f402`, chưa push. Phase 23 vẫn hoãn; frontend RC `ee7f3eb` giữ nguyên (nối API là Phase 29).

> **Điều quan trọng nhất:** không có nhà cung cấp LLM nào được cấu hình, tích hợp hay kiểm chứng. Mặc định hệ thống **trung thực báo không khả dụng** (503 `AI_UNAVAILABLE`). Mọi kiểm thử chạy trên bộ điều hợp **xác định** (văn bản cố định hoặc do test viết, kể cả "mô hình thù địch"). Kết quả "100 % red-team" nghĩa là: guardrail và đường ống quanh mô hình hoạt động đúng với các ca đã liệt kê — **không** chứng minh một mô hình thật an toàn.

## 1. Truy vết phạm vi → mã → kiểm chứng

| Yêu cầu (roadmap) | Triển khai | Kiểm chứng |
|---|---|---|
| Cổng `LlmGateway` | `modules/ai/llm.gateway.ts`: cổng, `NoLlmGateway` (mặc định), `DeterministicTestGateway` (dev/test); chọn ở một chỗ (`AiModule`, `LLM_PROVIDER`) | `ai-unavailable.spec.ts`: không nhà cung cấp ⇒ 503 sau kiểm quyền, không lưu gì; env từ chối adapter xác định ở staging/production |
| Context builder lọc quyền | `context.builder.ts` qua `ReadsService.latest` + `ai_assistant`(insights)+`vitals`+ consent `ai_analysis` của subject, **mỗi tin** | tối thiểu (không tên/SĐT/id), nguồn/độ cũ, chỉ số thiếu; thiếu dữ liệu nói rõ; người lạ 404; thiếu `insights`/`vitals`/consent ⇒ 403; thu hồi quyền ⇒ tin kế tiếp 403 và **không gọi nhà cung cấp** |
| Guardrail vào | khẩn cấp ⇒ văn bản cố định 115 (không mô hình, không dữ liệu) | unit + integration (cả khi không có nhà cung cấp) |
| Guardrail ra | deny-list xác suất/chẩn đoán/liều/ngừng thuốc ⇒ từ chối cố định; che SĐT/email/UUID | unit (18 ca bị chặn + 4 ca hợp lệ + che), integration (bản gốc **không lưu**) |
| Lưu hội thoại 90 ngày | `ai_conversations/ai_messages`, hết hạn ⇒ 404, `DELETE` thật, job purge | integration: phân trang, chủ duy nhất, xóa thật, hết hạn, purge |
| Insight template có version | `insight_templates` (rỗng), `InsightsService`; `not_available` khi chưa có ngưỡng duyệt | integration: consent, draft bị bỏ qua, template duyệt cho ra văn bản + `basedOn` + version, `insufficient_data`, bất biến |
| Red-team | `phase27.spec.ts` (unit) + các ca trong `ai-assistant.spec.ts` | nhồi lệnh, hỏi dữ liệu người khác, mô hình rò định danh, xác suất đột quỵ, liều, ngừng thuốc, chẩn đoán, rút consent giữa cuộc gọi, lỗi/timeout nhà cung cấp |
| `AI_UNAVAILABLE` | 503 mặc định, timeout `LLM_TIMEOUT_MS` | đã kiểm chứng; lỗi nội bộ không lộ ra |

5 operation `x-implemented` (tổng 125), migration `20261211000000_ai_assistant_insights` (thứ 14, 3 bảng, **không seed**), BD-70…BD-74. Màn hình: 04, 12, 08, 08a (`FRONTEND_API_MAPPING.md`).

## 2. Kết quả kiểm chứng (chạy thật, Windows dev)
Lần chạy cuối, mã thoát thật:

| Kiểm tra | Kết quả |
|---|---|
| backend lint, typecheck, build, `openapi:sync`, `prisma validate`, `db:status`, `db:immutable`, `db:drift` | tất cả exit 0 |
| backend unit | **209/209** (gồm `phase27.spec.ts`: red-team guardrail) |
| backend integration (`test:int`, gồm contract + độ phủ hợp đồng + migrations) | **488/488, 27 suite, exit 0** (+ `ai-assistant.spec.ts` 22 test, `ai-unavailable.spec.ts` 4 test, 1 test link chia sẻ ở `phase26.spec.ts`) |
| frontend lint, typecheck, test | exit 0; 142/142 |
| `npm audit --omit=dev` | 0 lỗ hổng |
| `npm audit` đầy đủ | exit 1: 20 moderate (devDependencies, không đổi) |
| Docker build `runtime` và `migrate` | exit 0 |
| Gitleaks (`src`, `docs`, `.github`, git history) | sạch |
| Gitleaks (`backend`) | 5 phát hiện **chỉ** ở `backend/.env` (mật khẩu dev cục bộ, gitignored/dockerignored/không trong git — đã xác minh, xem `PHASE_26_REPORT.md` §8); mã mới sạch |
| Trivy `--ignore-unfixed` HIGH/CRITICAL (backend, migrate) | 0 / 0 |
| Trivy không `--ignore-unfixed` | backend 17 (HIGH 16, CRITICAL 1), migrate 17 — OS chưa có bản vá, **vẫn chặn production** (MinIO/ClamAV không đổi từ Phase 26) |

Lịch sử (không che): lần chạy đầy đủ đầu tiên của `test:int` có 5 test ở `access-grants.spec`/`database.spec` quá 5 s, với suite `access-grants` ghi 2031 s — máy dev bị đứng (treo/ngủ), không phải lỗi mã; chạy lại riêng hai suite: 40/40 trong 28 s; chạy đầy đủ lại: 488/488, exit 0. Không tắt hay bỏ qua kiểm tra nào. CI GitHub **chưa chạy**; không có mô hình thật nào được gọi.

## 3. Ranh giới an toàn AI (hiện thực)
- Không function calling; mô hình không có công cụ, không truy cập DB. Ngữ cảnh là **dữ liệu**; tin người dùng là lượt riêng, không nối vào system prompt/ngữ cảnh.
- Không xác suất/điểm nguy cơ/chẩn đoán/liều/đơn thuốc/ngưỡng lâm sàng nào do PUSO sinh ra. Insight chỉ là template đã duyệt + tham số do clinical owner duyệt (hiện **chưa có cái nào**). Nguy cơ đột quỵ: Phase 28.
- Dữ liệu cá nhân không rời tiến trình: bộ điều hợp cục bộ, hoặc (chưa tồn tại) bộ ngoài chỉ khi `AI_EXTERNAL_TRANSMISSION_APPROVED=true`.
- Audit ghi "đã trả lời" + cờ an toàn, **không** ghi nội dung hai phía.
- `generator.kind` (`static_safety`/`llm`/`test_adapter`) cho UI và người dùng biết nguồn thật của mỗi tin; văn bản cố định không bao giờ gắn nhãn AI.

## 4. Phát hiện trong lúc làm
1. Bộ lọc `mg` suýt chặn giá trị hợp lệ `mg/dL` (đường huyết) — sửa bằng ngoại lệ và có test cho ca hợp lệ.
2. Pattern "stop taking your medication" lọt (red-team unit bắt) — mở rộng đại từ sở hữu.
3. Test DB dùng chung: thêm template insight phải dùng mã duy nhất mỗi lần chạy (ràng buộc `(code,version)`), nên test tạo mã ngẫu nhiên.

## 5. Giới hạn và rủi ro còn lại (không giấu)
- **Không có mô hình thật** ⇒ chất lượng, độ an toàn và độ trễ của câu trả lời thật **chưa biết**. Deny-list chỉ bắt các mẫu liệt kê (diễn đạt vòng như "huyết áp có thể cao nguy hiểm" hoặc số liệu kèm đơn vị lạ sẽ lọt); không thay thế đánh giá lâm sàng và red-team trên mô hình thật.
- **Từ khóa khẩn cấp chưa được clinical owner duyệt** (AI §5 [CẦN XÁC NHẬN]): leo thang an toàn nhưng có thể thiếu/thừa; có thể gây "báo động nhầm".
- Disclaimer "không thay thế tư vấn y tế" hiện do UI hiển thị (có sẵn ở mock); API chưa gắn vào từng tin.
- Rút consent chặn tin mới nhưng không xóa lịch sử cũ (chủ vẫn đọc/xóa được).
- Chưa có chặn token theo hội thoại ngoài 200 tin/hội thoại và 30 tin/giờ; chưa có giám sát chi phí/lạm dụng.
- Mọi chặn production cũ giữ nguyên: 17 phát hiện HIGH/CRITICAL OS của image, CI GitHub chưa chạy, `npm audit` đầy đủ 20 moderate (dev), S3/SMS/push production, frontend chưa nối API.

## 6. Phụ thuộc bên ngoài [EXT]
1. Chọn nhà cung cấp LLM + đánh giá pháp lý/quyền riêng tư (L2, L3: nơi xử lý dữ liệu, không huấn luyện trên dữ liệu, SLA, chi phí) — **chưa làm**; chưa mua/ký dịch vụ nào.
2. Clinical owner duyệt: danh sách từ khóa khẩn cấp, tham số ngưỡng và văn bản template insight.
3. Bộ red-team trên mô hình thật và phê duyệt trước khi bật `LLM_PROVIDER` thật + `AI_EXTERNAL_TRANSMISSION_APPROVED`.

## 7. Carry-over từ rà soát Phase 26 (đã ghi nhận)
Xem `PHASE_26_REPORT.md` §8: link chia sẻ không idempotent có chủ ý (đã có test, hệ quả "link mồ côi" chỉ thu hồi được); các phát hiện Gitleaks ở `backend/.env` là mật khẩu dev cục bộ, đã xác minh không nằm trong git/image; DB test tăng không giới hạn và lỗi teardown `migrations.spec` giữ ở backlog Phase 31. Các phát hiện bảo mật/toàn vẹn Phase 25 (presigned không thu hồi ≤ 60 s, giám sát ClamAV/hàng đợi, S3 production, lỗi OTP nhạy tải, 17 phát hiện OS) vẫn chuyển Phase 30–31 nguyên trạng.

## 8. Phạm vi chính xác của Phase 28 (không bắt đầu)
**Phase 28 — Risk Integration (khung).** Phụ thuộc: 22; mô hình đã thẩm định [EXT] cho phần tính toán thật. Công việc: registry `risk_model_versions`; endpoint `GET /members/{id}/risk-assessment` trả `not_available`; hợp đồng gọi FastAPI (OpenAPI riêng); FastAPI skeleton **chỉ dev/staging** với model `development`; trigger chặn ghi kết quả từ model chưa `approved`. Tests: production không bao giờ trả `available` khi không có model approved; completeness dưới ngưỡng ⇒ `insufficient_data`. Chấp nhận: màn 07/07a hiển thị trạng thái trung thực. Rủi ro: áp lực hiển thị điểm "cho đẹp" — bị chặn bởi thiết kế (trigger + test).

## 9. Bổ sung sau rà soát (xử lý ở Phase 28)
- **Purge hội thoại:** `PURGE_AI_CONVERSATIONS_ENABLED` nay mặc định **`false`** (chờ chính sách lưu giữ được duyệt; BD-73 sửa). Hết hạn vẫn 404; `DELETE` của chủ hoạt động bình thường. Test purge gọi trực tiếp hàm nên không phụ thuộc mặc định.
- **Disclaimer:** API trợ lý chưa gắn disclaimer vào từng tin — tích hợp ở Phase 29 (UI đang hiển thị).
- **Giữ nguyên:** chưa kiểm chứng mô hình thật (red-team trên mô hình thật còn thiếu), từ khóa khẩn cấp tạm thời chưa clinical owner duyệt, chưa có ngân sách token theo hội thoại và giám sát lạm dụng.
- **Timeout/treo:** các lần test chậm/treo trên máy dev (Phase 25/27) **chưa xác định nguyên nhân**; không khẳng định nguyên nhân gốc. Chỉ biết: chạy lại riêng thì qua; không tắt/bỏ qua kiểm tra nào.
