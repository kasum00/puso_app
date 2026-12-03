# BACKEND INTEGRATION PLAN (kế hoạch — chưa triển khai)

> **Phase 16–17:** thiết kế chi tiết đã chuyển sang `docs/backend/` (API_DESIGN, openapi.yaml, FRONTEND_API_MAPPING, AUTHORIZATION_MATRIX…). Khi có khác biệt, `docs/backend/` là bản mới hơn (vd. `me` thay cho `self`, chỉ chủ dữ liệu cấp quyền — BACKEND_DECISIONS BD-19). Tài liệu này giữ nguyên làm lịch sử Phase 15.

> Tài liệu này chỉ là **kế hoạch**. Không có backend nào được xây dựng trong repo. Frontend hiện gọi `services` (mock trong `src/services/mocks`). Thay mock bằng client HTTP theo cùng interface `src/services/interfaces/index.ts` là điểm tích hợp duy nhất.

## 1. Nguyên tắc
1. **Backend là ranh giới bảo mật.** Mọi kiểm tra trong `src/services/access/policy.ts` phải được thực thi lại ở server. Frontend giữ policy chỉ để giao diện hiển thị đúng (ẩn mục, hiện "không có quyền").
2. Giữ nguyên chữ ký interface; thay `mockServices` bằng `httpServices` trong `src/services/index.ts`.
3. Lỗi quyền trả **HTTP 403** với body `{ "code": "PERMISSION_DENIED", "memberId": "...", "scope": "vitals" }` → client ném `AccessDeniedError` (đã có `isAccessDenied` nhận dạng theo `code`) → UI tự hiện `PermissionDenied`.
4. Hết phiên → 401 → điều hướng `/welcome`, `queryClient.clear()`.

## 2. Ánh xạ service → API đề xuất

| Service (interface) | Endpoint đề xuất | Ghi chú |
|---|---|---|
| `auth.login/register/verifyOtp/logout/getSession` | `POST /auth/login`, `POST /auth/register`, `POST /auth/otp/verify`, `POST /auth/logout`, `GET /me` | Token httpOnly cookie; OTP qua nhà cung cấp SMS; giới hạn tần suất. |
| `user.getProfile/updateProfile` | `GET/PATCH /members/{id}/profile` | Chỉ chủ hồ sơ được PATCH. Bệnh nền/dị ứng thuộc scope `records`. |
| `health.getLatest/getSeries` | `GET /members/{id}/vitals/latest`, `GET /members/{id}/vitals/{metric}?range=` | scope `vitals`. Tổng hợp chuỗi ở server. |
| `health.listManual/addManual/updateManual/deleteManual` | `GET/POST /members/{id}/measurements`, `PATCH/DELETE /measurements/{mid}` | Server chạy lại `validateManual` (cùng ngưỡng). Lưu `source=manual`, `createdBy`, `updatedAt`; nhật ký thay đổi. |
| `device.*` | `GET /devices`, `POST /devices/{id}/pair`, … | BLE ghép đôi diễn ra trên app native; backend chỉ đăng ký thiết bị. |
| `family.*` | `GET /family/members`, `GET/PUT /family/members/{id}/permissions`, `POST /family/members/{id}/access-requests`, `POST /family/invitations` | **Chỉ chủ dữ liệu** được đổi quyền của mình; người xem chỉ được *yêu cầu*. Demo hiện cho người xem bật/tắt thay chủ để mô phỏng. |
| `access.getAccess/resolveOwner` | `GET /access/{memberId}`, `GET /resources/{kind}/{id}/owner` | `resolveOwner` không trả nội dung tài nguyên. |
| `risk.*`, `ai.getInsight` | `GET /members/{id}/risk`, `GET /members/{id}/insight` | scope `insights`. Mô hình nguy cơ cần duyệt lâm sàng; không trả xác suất. |
| `ai.ask` | `POST /ai/ask` | Server lọc ngữ cảnh theo quyền **trước khi** gọi LLM; guardrail y khoa; ghi log. |
| `alert.*` | `GET /alerts`, `GET /alerts/{id}`, `PATCH /alerts/{id}` | Lọc theo scope `alerts` ở server. |
| `emergency.*` | `POST /sos`, `POST /sos/{id}/cancel`, … | Tích hợp tổng đài 115/đối tác cần thỏa thuận pháp lý; vị trí chỉ gửi khi kích hoạt; scope `sos` cho thẻ y tế của người thân. |
| `appointment.*` | `GET /providers`, `GET /doctors`, `POST /appointments`, `PATCH /appointments/{id}` | Kiểm tra trùng lịch ở server (giao dịch). |
| `medication.*` | `GET /members/{id}/medications`, `GET /members/{id}/dose-logs`, `PATCH /dose-logs/{id}` | scope `meds`. |
| `record.*` | `GET /members/{id}/records`, `GET /records/{id}`, `POST /members/{id}/records` (multipart) | scope `records`; quét mã độc, giới hạn MIME/kích thước, lưu trữ mã hóa. |
| `report.*` | `GET /reports/{scope}`, `POST /reports/{scope}/shares` | Báo cáo tạo ở server từ dữ liệu được phép; link chia sẻ có hạn, thu hồi được. |
| `consent.*`, `notification.*` | `GET/PUT /consents/{id}`, `GET /access-log`, `GET /notifications` | Nhật ký truy cập ghi ở server (không sửa được). |

## 3. Bộ nhớ đệm phía client
- Giữ khóa query hiện tại (`['latest', memberId]`, …). Khi nhận 403 hoặc sự kiện thay đổi quyền (push/WebSocket), gọi `onPermissionChanged(queryClient)`.
- Không persist cache dữ liệu sức khỏe xuống storage của trình duyệt.

## 4. Thực thi quyền phía server (bắt buộc)
- Mỗi endpoint member-scoped: `assertAccess(viewer, memberId, scope)` với cùng bảng scope (10 scope) và mặc định từ chối.
- Truy vấn danh sách tổng hợp (alerts, appointments, notifications, reports) lọc ở tầng truy vấn DB, không lọc sau khi trả về client.
- Ghi audit log mỗi lần người thân đọc dữ liệu.
- Kiểm thử: chuyển 23 ca trong `src/tests/permissions.test.tsx` thành test API.

## 5. Phụ thuộc chưa có (backend-required)
SMS OTP thật • ghép đôi BLE thật & đồng bộ đồng hồ • lưu tệp thật • gửi thông báo/push • SOS thật (115, vị trí GPS) • thanh toán/đổi gói • xóa tài khoản thật • AI/LLM thật • tích hợp bệnh viện (HL7/FHIR) • chia sẻ báo cáo bằng link thật.
