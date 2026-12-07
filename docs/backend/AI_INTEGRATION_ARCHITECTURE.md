# AI & STROKE RISK INTEGRATION ARCHITECTURE (Phase 16)

> Kiến trúc tích hợp, **không** phải thiết kế mô hình. PUSO **không tự tạo** thuật toán đánh giá nguy cơ đột quỵ trong phase này. Mọi mô hình/quy tắc lâm sàng phải có: chủ sở hữu lâm sàng, bằng chứng, thẩm định trên quần thể mục tiêu, phê duyệt và version — trước khi kết quả được hiển thị cho người dùng.

## 1. Hiện trạng frontend (tại `ee7f3eb`)
- Màn 07/07a hiển thị điểm nguy cơ, mức, các yếu tố và giải thích từ **dữ liệu seed** của mock (`risk.get`). Không có nguồn lâm sàng.
- Màn 04/12 hiển thị insight văn bản từ seed (`ai.getInsight`).
- Màn 08/08a là chat với câu trả lời mock (`useChat`), có cảnh báo "không thay thế bác sĩ".
- UI đã có trạng thái "chưa đủ dữ liệu" và "AI tạm thời không khả dụng" → backend có thể trả trạng thái trung thực mà không phải đổi giao diện.

## 2. Tách biệt ba thành phần (nguyên tắc cốt lõi)

| Thành phần | Làm gì | **Không** làm gì |
|---|---|---|
| **Risk engine** (FastAPI, dài hạn) | Tính nguy cơ từ đặc trưng có cấu trúc bằng mô hình đã thẩm định; trả mức, điểm, độ tin cậy, yếu tố đóng góp, version | Không nhận văn bản tự do; không chạy khi thiếu dữ liệu tối thiểu |
| **Insight generator** (NestJS `ai`) | Văn bản giải thích xu hướng từ **template đã duyệt** điền số liệu (MVP); về sau LLM diễn đạt lại kết quả có cấu trúc | Không sinh xác suất, chẩn đoán, liều thuốc |
| **LLM assistant** (qua LLM gateway) | Trả lời câu hỏi chung về sức khỏe, giải thích dữ liệu người dùng được phép xem, hướng dẫn dùng app | **Không bao giờ** tính hay "ước lượng" nguy cơ đột quỵ, không chẩn đoán, không kê đơn; nếu được hỏi xác suất → dẫn tới màn 07 (kết quả của engine) hoặc khuyên gặp bác sĩ |

Con số nguy cơ chỉ có **một** nguồn: bảng `risk_assessments` do risk engine ghi, gắn `model_version_id`. LLM chỉ được *đọc lại* kết quả đó.

## 3. Pipeline (khi có mô hình được duyệt)

```mermaid
flowchart LR
  RAW[health_measurements<br/>+ health_profiles<br/>+ medical_history_items] --> FE[Feature extraction<br/>cửa sổ 28 ngày, quality ∈ good/fair]
  FE --> BL[Baseline cá nhân<br/>personal_baselines]
  FE --> DQ{Đủ dữ liệu?<br/>ngưỡng theo model card}
  DQ -- không --> ND[status=insufficient_data<br/>+ thiếu gì]
  DQ -- có --> INF[Risk engine FastAPI<br/>model version X]
  BL --> INF
  INF --> FAC[Yếu tố đóng góp<br/>theo phương pháp của model]
  FAC --> VAL[Kiểm tra đầu ra<br/>phạm vi, nhất quán]
  VAL --> ST[(risk_assessments<br/>+ model_version_id<br/>+ data_completeness)]
  ST --> EXP[Giải thích bằng template đã duyệt<br/>tùy chọn: LLM diễn đạt lại]
  ST --> MON[Giám sát: drift, phân bố,<br/>tỉ lệ insufficient_data]
  MON --> HO[Human oversight<br/>clinical owner review]
```

| Bước | Thiết kế |
|---|---|
| Raw data | Chỉ dữ liệu của subject có consent `ai_analysis`; loại `quality=poor` (ngoài phạm vi kỹ thuật đã bị từ chối khi ingest); ghi rõ nguồn manual/device |
| Feature extraction | Mã đặc trưng có version (`feature_set_version`), tính từ rollup ngày; định nghĩa đặc trưng đi kèm model card, **không** tự định nghĩa trong phase này |
| Baseline | `median_28d_v0` là **tạm thời** cho hiển thị xu hướng (HEALTH_DATA_ARCHITECTURE §7), không phải đặc trưng lâm sàng đã thẩm định |
| Model inference | Service FastAPI nội bộ `POST /v1/assess` (mạng riêng, mTLS hoặc token dịch vụ), timeout 5 s, idempotent theo `(subject, feature_hash, model_version)` |
| Risk factors | Chỉ hiển thị yếu tố mà model cung cấp kèm phương pháp giải thích được duyệt; nhãn tiếng Việt từ danh mục đã duyệt |
| Explanation | Template đã duyệt; nếu dùng LLM để diễn đạt: đầu vào chỉ là JSON kết quả, đầu ra qua guardrail §5, giữ nguyên mọi con số |
| Clinical validation | Thẩm định ngoài phạm vi kỹ thuật: tập dữ liệu, chỉ số (AUC, hiệu chuẩn), nhóm tuổi người cao tuổi Việt Nam **[EXT]** |
| Versioning | `risk_model_versions(code, version, kind, validation_status: development/clinical_validation/approved/suspended/retired, clinical_owner, model_card_ref, min_data_completeness, approved_at)`; chỉ version `approved` được ghi `risk_assessments` (ứng dụng + trigger) |
| Monitoring | Phân bố đầu ra theo tuần, tỉ lệ `insufficient_data`, độ trễ, lỗi; cảnh báo drift → clinical owner |
| Human oversight | Mức `high` không tự động gửi thông báo khẩn — chỉ hiển thị + khuyến nghị liên hệ bác sĩ; quy trình leo thang do clinical owner định nghĩa **[CẦN XÁC NHẬN]** |

## 4. Trạng thái trả về (MVP)

`GET /members/{memberId}/risk-assessment`:

| `status` | Khi nào | UI |
|---|---|---|
| `not_available` | Chưa có model nào `approved` (**mặc định MVP**) | Trạng thái trống đã có ở 07: "Tính năng đánh giá nguy cơ đang được thẩm định" |
| `consent_required` | Subject chưa đồng ý `ai_analysis` | Liên kết tới 21 |
| `insufficient_data` | Có model, thiếu dữ liệu tối thiểu | Hiện thiếu gì (vd. "cần ≥ 14 ngày huyết áp") |
| `withheld_low_confidence` | Có kết quả nhưng độ tin cậy dưới ngưỡng model card | "Chưa đủ tin cậy để hiển thị" |
| `available` | `risk_assessments.status=computed` | Nhóm mức (`low/moderate/elevated` — không có xác suất số), yếu tố, version, thời điểm, độ đầy đủ dữ liệu, disclaimer |

Dữ liệu seed điểm nguy cơ của mock **không** được chuyển vào DB.

## 5. LLM assistant — guardrails

| Lớp | Biện pháp |
|---|---|
| Ngữ cảnh | Server tự dựng ngữ cảnh: tóm tắt số liệu (đã lọc theo quyền người gọi, consent của subject), **không** tên/SĐT/địa chỉ; không đưa nội dung tệp tải lên ở MVP |
| System prompt | Cố định, có version; vai trò "trợ lý thông tin sức khỏe, không phải bác sĩ" |
| Không công cụ | LLM không có function calling truy vấn DB/hành động ở MVP |
| Lọc đầu vào | Phát hiện dấu hiệu khẩn cấp (từ khóa đột quỵ cấp: méo miệng, yếu nửa người, nói khó…) → trả lời cố định hướng dẫn gọi 115 + nút SOS, **không** gọi LLM. Danh sách từ khóa do clinical owner duyệt **[CẦN XÁC NHẬN]** |
| Lọc đầu ra | Chặn: xác suất/phần trăm nguy cơ, chẩn đoán khẳng định, liều thuốc, khuyên ngừng thuốc → thay bằng câu từ chối an toàn; gắn `safety.flag` |
| Disclaimer | Mọi câu trả lời kèm nhắc "không thay thế tư vấn y tế" (UI đã có) |
| Lưu trữ | `ai_messages` giữ 90 ngày, người dùng xóa được (`DELETE /ai/conversations/{id}`); không dùng để huấn luyện |
| Nhà cung cấp | Chưa chọn. Tiêu chí: không lưu/huấn luyện trên dữ liệu, vị trí xử lý dữ liệu (SECURITY §10 L2–L3), SLA, chi phí. Truy cập qua `LlmGateway` port để đổi nhà cung cấp |
| Lỗi | Timeout 20 s / lỗi nhà cung cấp → `503 AI_UNAVAILABLE` (UI có trạng thái này) |
| Chi phí | Rate limit 30 tin/giờ/người, giới hạn token/hội thoại |
| Đánh giá | Bộ câu hỏi kiểm thử (red team): prompt injection, hỏi dữ liệu người khác, hỏi xác suất đột quỵ, hỏi liều thuốc — chạy trong CI khi đổi prompt/model |

## 5.1 Insight (04, 12) MVP
Template có version + điều kiện kích hoạt kỹ thuật (vd. "huyết áp trung bình 7 ngày cao hơn baseline cá nhân X mmHg") — ngưỡng X là **tham số do clinical owner phê duyệt**; khi chưa có → `status: not_available` và UI ẩn thẻ insight. `basedOn[]` liệt kê dữ liệu đã dùng.

## 6. Dữ liệu thiếu / chất lượng thấp
- Ngưỡng dữ liệu tối thiểu là thuộc tính của model version (`min_data_completeness` + yêu cầu chi tiết trong model card `model_card_ref`), không hardcode trong code.
- `data_completeness` = tỉ lệ ngày có dữ liệu hợp lệ trên cửa sổ cho từng đặc trưng bắt buộc; dưới ngưỡng → `insufficient_data`.
- Dữ liệu nhập tay được chấp nhận nếu model card cho phép; được đánh dấu trong `inputs_summary`.
- Khoảng trống dài (> 7 ngày) không được nội suy.

## 7. Triển khai theo giai đoạn
| Giai đoạn | Nội dung |
|---|---|
| MVP | `risk` trả `not_available`; `ai` insight `not_available` hoặc template đã duyệt; chat qua LLM gateway với guardrail (nếu chọn được nhà cung cấp — nếu không: `AI_UNAVAILABLE`) |
| Mở rộng | Registry model, FastAPI skeleton chạy model "giả" **chỉ ở dev/staging** để kiểm thử tích hợp, gắn `validation_status=development` và không bao giờ bật ở prod |
| Dài hạn | Model thẩm định, monitoring, feature store, MLOps |

## 8. Cần từ bên ngoài [EXT]
1. Clinical owner (bác sĩ/nhóm chuyên môn) chịu trách nhiệm quy tắc & mô hình.
2. Mô hình hoặc công cụ đánh giá nguy cơ đã công bố/được phép sử dụng, kèm điều kiện áp dụng cho người Việt Nam.
3. Danh mục yếu tố nguy cơ và văn bản giải thích đã duyệt.
4. Đánh giá phân loại thiết bị y tế (SECURITY §10 L4).

## 9. Trạng thái triển khai (Phase 27, cục bộ)
Đã có: cổng `LlmGateway` (mặc định `none` ⇒ `503 AI_UNAVAILABLE`), ngữ cảnh lọc quyền + consent `ai_analysis` kiểm lại mỗi tin, guardrail vào/ra, hội thoại 90 ngày, insight template (`not_available` khi chưa có ngưỡng duyệt), bộ red-team. **Chưa có:** nhà cung cấp LLM thật (L2/L3), từ khóa khẩn cấp và ngưỡng insight được duyệt, `risk-assessment` (Phase 28). Chi tiết: BD-70…BD-74, `PHASE_27_REPORT.md`.

## 10. Trạng thái triển khai (Phase 28, cục bộ)
Đã có: registry `risk_model_versions` (rỗng), `risk_assessments` append-only, trigger chỉ nhận model `approved`, `RiskEngine` port (mặc định `none` ⇒ `not_available`), client FastAPI (5 s, kiểm schema/model/môi trường), hợp đồng `risk-engine.openapi.yaml`, khung `risk-engine/` dev/staging. **Không có model nào**: mọi kết quả thật là `not_available`. Bổ sung so với thiết kế: cột `input_spec`; 503 `RISK_ENGINE_UNAVAILABLE`; `min_data_completeness` lấy từ model (không hardcode). Chi tiết: BD-75…BD-78, `PHASE_28_REPORT.md`.
