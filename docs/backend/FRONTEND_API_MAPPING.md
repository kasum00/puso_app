# FRONTEND ↔ API MAPPING (Phase 17)

> Ma trận ánh xạ **Screen → Route → Frontend service → Backend module → Endpoint → Entity** cho đủ 75 màn hình của frontend tại checkpoint `ee7f3eb`. Cột *Frontend service* được trích tự động từ mã nguồn (`src/features/**/pages/*.tsx` gọi `services.*`), không phải suy đoán. **Phase này không sửa frontend**; tài liệu là kế hoạch cho Phase tích hợp (BACKEND_IMPLEMENTATION_PLAN Phase 29).

## 1. Cách tích hợp không phá giao diện

- Frontend đã có ranh giới `Services` (`src/services/interfaces`) và hai bản cài đặt: `mockServices` và (sẽ có) `httpServices`. Chọn qua biến môi trường `VITE_API_MODE=mock|http`, cho phép thay từng nhóm service một (`mock` cho nhóm chưa có API).
- Một `apiClient` duy nhất: base URL, Bearer token trong bộ nhớ, tự refresh một lần khi 401, chuyển `application/problem+json` thành lỗi có `code`; `PERMISSION_DENIED` → `AccessDeniedError(memberId, scope)` **giữ nguyên lớp lỗi hiện có** nên `PermissionDenied`/`ScreenGate` không phải sửa.
- **Adapter** (trong `httpServices`, không trong component) chuyển DTO API → kiểu domain hiện tại:
  - `memberId`: frontend dùng `'self'`, API dùng `me` → map hai chiều.
  - Thời gian: API trả ISO; adapter sinh nhãn hiển thị (`"Hôm nay, 08:30"`) bằng `Intl.DateTimeFormat('vi-VN')` theo `timeZone` của người dùng.
  - Chỉ số và enum: API dùng `snake_case` (`blood_pressure`, `follow_up`, nguồn `watch|cuff|manual`) ↔ frontend `bloodPressure`, `followUp`, `device|manual`.
  - Danh sách phân trang `{items, page}` → mảng (trang đầu) cho các màn hiện không phân trang; thêm "Xem thêm" ở phase tích hợp nếu cần.
- TanStack Query key giữ nguyên; `staleTime` theo loại dữ liệu (vitals 60 s, danh bạ 1 h).

## 1.1 Cách server dựng `FamilyMember` (thay `redactMember`)
`GET /family/members` trả cho **người gọi**: chính họ (`memberId: "me"`) + từng subject có quan hệ `active`. Với mỗi subject, server tính `access.scopes` từ grant còn hạn, rồi **chỉ điền** `status` khi có `summary`, `device` khi có `device`, `contact` khi có `contact`; các phần bị bỏ được liệt kê trong `redacted[]`. Nhãn quan hệ (`relationLabel`) là theo góc nhìn người gọi. Đây chính là logic `redactMember` của mock chuyển sang server — frontend không còn tự lọc (giữ lọc phía client như lớp phòng thủ thứ hai cho tới khi gỡ mock).

## 2. Ma trận tích hợp 75 màn hình

Ký hiệu: **R** bắt buộc cho MVP • **O** tùy chọn • **S** dùng chung (component) • **N** chưa có backend trong phạm vi • **X** phụ thuộc bên ngoài (đi kèm R/O: `R+X`) • **L** chỉ cục bộ / tĩnh • **—** bỏ khi tích hợp. Cột *Frontend service* là hàm trong `src/services/interfaces` mà màn hình gọi hôm nay (trích từ mã nguồn); `(mới)` = API cần thêm vì dữ liệu hiện hardcode hoặc không được lưu.

| Màn | Tên | Route | Frontend service | Backend module | Endpoint | Entity / bảng | Mức |
|---|---|---|---|---|---|---|---|
| **01** | Chào mừng | `/welcome` | — | — | (tĩnh) | — | L |
| **02** | Đăng nhập | `/login` | `auth.login` | auth | `POST /auth/login` | users, auth_sessions, refresh_tokens | R |
|  |  |  | `(mới)` | auth | `POST /auth/otp/login/start` → `POST /auth/otp/verify` (19.1) | otp_challenges, auth_sessions | R+X |
|  |  |  | `(mới)` | — | `POST /auth/recovery/start` | — | O |
| **02a** | Đăng ký tài khoản | `/register` | `auth.register` | auth | `POST /auth/register` | users, otp_challenges | R+X |
| **02b** | Xác thực OTP | `/register/otp` | `auth.verifyOtp` | auth | `POST /auth/otp/verify` | otp_challenges, auth_sessions | R+X |
| **02c** | Chọn vai trò sử dụng | `/onboarding/role` | `(mới)` | — | `PATCH /me` | — | R |
| **02d** | Hồ sơ sức khỏe cá nhân | `/onboarding/profile` | `(mới)` | — | `PUT /me/health-profile` | — | R |
| **02e** | Tiền sử bệnh lý | `/onboarding/history` | `(mới)` | — | `PUT /me/medical-history` | — | R |
| **02f** | Đồng thuận dữ liệu sức khỏe | `/onboarding/consent` | `(mới)` | — | `PUT /me/consents/{purpose}` | — | R |
|  |  |  | `(mới)` | — | `GET /me/consents` | — | R |
| **03** | Kết nối PUSO Watch | `/onboarding/watch` | `(mới)` | — | `GET /devices` | — | O |
| **03a** | Quét Bluetooth | `/devices/scan` | — | — | (BLE trên thiết bị — không có API) | — | X |
| **03b** | Xác nhận ghép đôi | `/devices/pair` | `device.pairNew` | devices | `POST /devices/pairings` | devices, device_assignments | R+X |
| **03c** | Kết nối thành công | `/devices/success` | `(mới)` | — | `GET /devices` | — | O |
| **04** | Trang chủ | `/home` | `ai.getInsight` | ai | `GET /members/{memberId}/insights/latest` | ai_insights | R+X |
|  |  |  | `appointment.doctors` | care-directory | `GET /doctors` | doctors | O |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `family.listMembers` | family | `GET /family/members` | care_relationships, access_grants | R |
|  |  |  | `family.listTasks` | family | `GET /care-tasks` | care_tasks | O |
|  |  |  | `family.toggleTask` | family | `PATCH /care-tasks/{taskId}` | care_tasks | O |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `(mới)` | — | `GET /notifications/unread-count` | — | S |
| **05** | Sức khỏe | `/health` | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `record.list` | records | `GET /members/{memberId}/records` | health_records | O |
|  |  |  | `risk.get` | risk | `GET /members/{memberId}/risk-assessment` | risk_assessments, risk_model_versions | R+X |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
|  |  |  | `(mới)` | — | `GET /members/{memberId}/health-profile` | — | O |
| **06** | Chi tiết huyết áp | `/health/vitals/bloodPressure` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
|  |  |  | `(mới)` | — | `GET /members/{memberId}/baselines` | — | O |
| **06a** | Chi tiết nhịp tim | `/health/vitals/heartRate` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **06b** | Chi tiết HRV | `/health/vitals/hrv` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **06c** | Chi tiết SpO₂ | `/health/vitals/spo2` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **06d** | Phân tích giấc ngủ | `/health/vitals/sleep` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **06e** | Chi tiết vận động | `/health/vitals/activity` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **07** | Nguy cơ đột quỵ | `/health/risk` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `risk.get` | risk | `GET /members/{memberId}/risk-assessment` | risk_assessments, risk_model_versions | R+X |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **07a** | Yếu tố nguy cơ & giải thích AI | `/health/risk/factors` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `risk.get` | risk | `GET /members/{memberId}/risk-assessment` | risk_assessments, risk_model_versions | R+X |
| **08** | PUSO AI — Trợ lý sức khỏe | `/ai` | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `useChat` | ai | `POST /ai/conversations/{conversationId}/messages` | ai_conversations, ai_messages | R+X |
|  |  |  | `(mới)` | — | `POST /ai/conversations` | — | R |
| **08a** | PUSO AI — Chi tiết hội thoại | `/ai/conversation` | `useChat` | ai | `POST /ai/conversations/{conversationId}/messages` | ai_conversations, ai_messages | R+X |
|  |  |  | `(mới)` | — | `GET /ai/conversations/{conversationId}/messages` | — | R |
|  |  |  | `(mới)` | — | `DELETE /ai/conversations/{conversationId}` | — | O |
| **09** | Cảnh báo sức khỏe | `/alerts` | `alert.list` | alerts | `GET /alerts` | health_alerts, alert_recipients | R |
|  |  |  | `family.listMembers` | family | `GET /family/members` | care_relationships, access_grants | O |
| **10** | Chi tiết cảnh báo | `/alerts/:alertId` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `alert.get` | alerts | `GET /alerts/{alertId}` | health_alerts | R |
|  |  |  | `alert.markRead` | alerts | `POST /alerts/{alertId}/read` | alert_recipients | R |
|  |  |  | `alert.setState` | alerts | `PATCH /alerts/{alertId}` | health_alerts, alert_events | R |
|  |  |  | `family.getMember` | family | `GET /family/members/{memberId}` | care_relationships | R |
|  |  |  | `health.getSeries` | health-data | `GET /members/{memberId}/vitals/{metric}/series` | measurement_rollups_hourly/daily, health_measurements | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **11** | Gia đình | `/family` | `family.listMembers` | family | `GET /family/members` | care_relationships, access_grants | R |
|  |  |  | `family.sendNudge` | family | `POST /members/{memberId}/nudges` | notifications | R |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `medication.list` | medications | `GET /members/{memberId}/medications` | medications, medication_schedules | R |
|  |  |  | `user.getProfile` | identity | `GET /me` | users, user_profiles | R |
| **12** | Sức khỏe người thân | `/family/:memberId` | `ai.getInsight` | ai | `GET /members/{memberId}/insights/latest` | ai_insights | O+X |
|  |  |  | `alert.list` | alerts | `GET /alerts` | health_alerts, alert_recipients | R |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `family.getMember` | family | `GET /family/members/{memberId}` | care_relationships | R |
|  |  |  | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `medication.logs` | medications | `GET /members/{memberId}/dose-events` | dose_events | R |
| **12a** | Thêm người thân | `/family/add` | `family.invite` | family | `POST /family/invitations` | family_invitations | R |
| **12b** | Lời mời gia đình | `/family/invite` | `(mới)` | — | `GET /family/invitations` | — | R |
|  |  |  | `(mới)` | — | `POST /family/invitations/{invitationId}/accept` | — | R |
|  |  |  | `(mới)` | — | `POST /family/invitations/{invitationId}/decline` | — | R |
| **12c** | Quyền chia sẻ gia đình | `/family/:memberId/permissions` | `family.getMember` | family | `GET /family/members/{memberId}` | care_relationships | R |
|  |  |  | `family.getPermissions` | access | `GET /family/members/{memberId}/permissions` | access_grants | R |
|  |  |  | `useAccess.setPermission` | access | `PUT /me/grants/users/{granteeUserId}` | access_grants | R |
|  |  |  | `useAccess.applyPreset` | access | `POST /me/grants/users/{granteeUserId}/preset` | access_grants | R |
|  |  |  | `useAccess.requestAccess` | access | `POST /members/{memberId}/access-requests` | access_requests | R |
|  |  |  | `(mới)` | — | `GET /me/grants` | — | R |
|  |  |  | `(mới)` | — | `DELETE /me/grants/{grantId}` | — | R |
| **12d** | Việc chăm sóc gia đình | `/family/tasks` | `family.addTask` | family | `POST /care-tasks` | care_tasks | R |
|  |  |  | `family.listTasks` | family | `GET /care-tasks` | care_tasks | R |
|  |  |  | `family.toggleTask` | family | `PATCH /care-tasks/{taskId}` | care_tasks | R |
| **13** | Khẩn cấp SOS | `/emergency` | `emergency.getMedicalCard` | emergency | `GET /members/{memberId}/medical-card` | health_profiles, medical_history_items, medications, emergency_contacts | R |
|  |  |  | `emergency.reset` | emergency | `(bỏ — trạng thái do server quản lý)` | — | — |
|  |  |  | `emergency.start` | emergency | `POST /emergency/events` | emergency_events | R |
| **13a** | Đếm ngược SOS | `/emergency/countdown` | `emergency.activate` | emergency | `POST /emergency/events/{eventId}/activate` | emergency_events, emergency_timeline_entries | R+X |
|  |  |  | `emergency.cancel` | emergency | `POST /emergency/events/{eventId}/cancel` | emergency_events | R |
|  |  |  | `(mới)` | — | `PUT /emergency/events/{eventId}/location` | — | O |
| **13b** | Theo dõi phản hồi SOS | `/emergency/tracking` | `emergency.complete` | emergency | `POST /emergency/events/{eventId}/resolve` | emergency_events | R |
|  |  |  | `emergency.getEvent` | emergency | `GET /emergency/events/current` | emergency_events, emergency_timeline_entries | R |
| **13c** | Thẻ y tế khẩn cấp | `/emergency/medical-card` | `emergency.getMedicalCard` | emergency | `GET /members/{memberId}/medical-card` | health_profiles, medical_history_items, medications, emergency_contacts | R |
|  |  |  | `family.listMembers` | family | `GET /family/members` | care_relationships, access_grants | R |
|  |  |  | `(mới)` | — | `GET /me/emergency-contacts` | — | R |
|  |  |  | `(mới)` | — | `PUT /me/emergency-contacts` | — | O |
| **14** | Chăm sóc | `/care` | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
| **15** | Tìm bệnh viện | `/care/hospitals` | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
| **15a** | Thông tin bệnh viện | `/care/hospitals/:providerId` | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
|  |  |  | `(mới)` | — | `GET /providers/{providerId}` | — | R |
| **15b** | Tìm bác sĩ | `/care/doctors` | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
| **15c** | Hồ sơ bác sĩ | `/care/doctors/:doctorId` | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
|  |  |  | `(mới)` | — | `GET /doctors/{doctorId}` | — | R |
|  |  |  | `(mới)` | — | `GET /doctors/{doctorId}/availability` | — | R |
| **15d** | Chọn ngày giờ khám | `/appointments/new/:doctorId` | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `appointment.reschedule` | appointments | `PATCH /appointments/{appointmentId}` | appointments, appointment_events | R+X |
|  |  |  | `(mới)` | — | `GET /doctors/{doctorId}/availability` | — | R |
| **15e** | Xác nhận lịch khám | `/appointments/:appointmentId/confirmation` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `appointment.book` | appointments | `POST /appointments` | appointments, appointment_events | R+X |
|  |  |  | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.getAppointment` | appointments | `GET /appointments/{appointmentId}` | appointments | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
| **15f** | Quản lý lịch khám | `/appointments` | `appointment.cancel` | appointments | `POST /appointments/{appointmentId}/cancel` | appointments, appointment_events | R |
|  |  |  | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
| **16** | Kế hoạch sức khỏe cá nhân | `/plan` | `risk.advanceGoal` | programs | `POST /goals/{goalId}/check-ins` | goal_check_ins | R |
|  |  |  | `risk.getPrograms` | programs | `GET /program-enrollments` | program_enrollments, enrollment_actions, health_goals | R |
| **16a** | Thiết lập mục tiêu | `/plan/goals` | `risk.addGoal` | programs | `POST /members/{memberId}/goals` | health_goals | R |
| **16b** | Tiến độ tuần | `/plan/weekly` | `(mới)` | — | `GET /members/{memberId}/goals/weekly-summary` | — | R |
|  |  |  | `(mới)` | — | `GET /members/{memberId}/goals` | — | R |
| **17** | Chương trình phòng ngừa đột quỵ | `/prevention` | `risk.getPrograms` | programs | `GET /program-enrollments` | program_enrollments, enrollment_actions, health_goals | R |
|  |  |  | `(mới)` | — | `GET /programs` | — | R |
| **17a** | Đăng ký chương trình | `/prevention/enroll` | `risk.enroll` | programs | `POST /programs/{programId}/enrollments` | program_enrollments | R |
|  |  |  | `(mới)` | — | `GET /programs/{programId}` | — | R |
| **17b** | Tiến độ chương trình | `/prevention/progress` | `risk.getPrograms` | programs | `GET /program-enrollments` | program_enrollments, enrollment_actions, health_goals | R |
|  |  |  | `risk.toggleProgramAction` | programs | `PATCH /program-enrollments/{enrollmentId}/actions/{actionId}` | enrollment_actions | R |
| **18** | Hồ sơ y tế hợp nhất | `/records` | `family.getPermissions` | access | `GET /family/members/{memberId}/permissions` | access_grants | R |
|  |  |  | `record.list` | records | `GET /members/{memberId}/records` | health_records | R |
| **18a** | Chi tiết hồ sơ y tế | `/records/:recordId` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `record.get` | records | `GET /records/{recordId}` | health_records, file_objects | R |
|  |  |  | `(mới)` | — | `GET /records/{recordId}/file` | — | R |
| **18b** | Tải lên tài liệu y tế | `/records/upload` | `record.upload` | records + files | `POST /members/{memberId}/records/uploads → PUT S3 → POST /members/{memberId}/records` | file_objects, health_records | R |
| **18c** | Chia sẻ báo cáo sức khỏe | `/reports/share` | `report.get` | reports | `GET /reports/personal | /reports/family` | (đọc từ health-data, medications, alerts…) | R |
|  |  |  | `report.share` | reports | `POST /reports → POST /reports/{reportId}/shares` | health_reports, report_shares | R |
|  |  |  | `report.shares` | reports | `GET /reports/shares` | report_shares | R |
|  |  |  | `(mới)` | — | `DELETE /reports/shares/{shareId}` | — | R |
| **19** | Quản lý thiết bị | `/devices` | `device.connect` | devices | `POST /devices/{deviceId}/status-reports` | device_sync_logs | R+X |
|  |  |  | `device.list` | devices | `GET /devices` | devices, device_assignments, device_sync_logs | R |
| **19a** | Chẩn đoán thiết bị | `/devices/diagnostics` | `device.calibrate` | devices | `POST /devices/{deviceId}/status-reports` | device_sync_logs | R+X |
|  |  |  | `device.list` | devices | `GET /devices` | devices, device_assignments, device_sync_logs | R |
|  |  |  | `(mới)` | — | `GET /devices/{deviceId}/diagnostics` | — | O |
| **19b** | Cập nhật phần mềm | `/devices/firmware` | `device.list` | devices | `GET /devices` | devices, device_assignments, device_sync_logs | R |
|  |  |  | `device.startFirmwareUpdate` | devices | `POST /devices/{deviceId}/status-reports` | device_sync_logs, firmware_releases | R+X |
|  |  |  | `(mới)` | — | `GET /devices/{deviceId}/firmware` | — | R |
| **20** | Cá nhân | `/profile` | `auth.logout` | auth | `POST /auth/logout` | auth_sessions | R |
|  |  |  | `consent.list` | consent | `GET /me/consents` | consent_purposes, consent_records | R |
|  |  |  | `device.list` | devices | `GET /devices` | devices, device_assignments, device_sync_logs | R |
|  |  |  | `family.listMembers` | family | `GET /family/members` | care_relationships, access_grants | R |
|  |  |  | `useChat` | ai | `POST /ai/conversations/{conversationId}/messages` | ai_conversations, ai_messages | R+X |
| **21** | Quyền riêng tư & đồng thuận | `/settings/privacy` | `(mới)` | — | `GET /me/consents` | — | R |
|  |  |  | `(mới)` | — | `POST /me/deletion-request` | — | O |
|  |  |  | `(mới)` | — | `GET /auth/sessions` | — | O |
| **21a** | Quản lý chia sẻ dữ liệu | `/settings/privacy/sharing` | `appointment.dataRequests` | access | `GET /me/data-requests` | provider_data_requests | R+X |
|  |  |  | `appointment.respondDataRequest` | access | `POST /data-requests/{requestId}/respond` | provider_data_requests, access_grants | R+X |
|  |  |  | `consent.list` | consent | `GET /me/consents` | consent_purposes, consent_records | R |
|  |  |  | `consent.set` | consent | `PUT /me/consents/{purpose}` | consent_records | R |
|  |  |  | `family.getPermissions` | access | `GET /family/members/{memberId}/permissions` | access_grants | R |
|  |  |  | `(mới)` | — | `GET /me/grants` | — | R |
|  |  |  | `(mới)` | — | `GET /me/provider-connections` | — | R |
|  |  |  | `(mới)` | — | `GET /me/consents/history` | — | O |
| **21b** | Lịch sử truy cập dữ liệu | `/settings/privacy/history` | `consent.accessLog` | consent | `GET /me/access-log` | audit_logs | R |
| **22** | Trung tâm thông báo | `/notifications` | `notification.list` | notifications | `GET /notifications` | notifications | R |
|  |  |  | `notification.markAllRead` | notifications | `POST /notifications/read-all` | notifications | R |
|  |  |  | `notification.markRead` | notifications | `POST /notifications/{notificationId}/read` | notifications | R |
|  |  |  | `(mới)` | — | `GET /access-requests` | — | O |
|  |  |  | `(mới)` | — | `POST /access-requests/{requestId}/approve` | — | O |
| **23** | Cài đặt trợ năng | `/settings/accessibility` | — | — | (chỉ lưu cục bộ — tùy chọn trợ năng; đồng bộ qua PATCH /me ở mở rộng) | — | L |
| **24** | Quản lý gói dịch vụ | `/settings/subscription` | — | — | (chưa có — gói dịch vụ/thanh toán ngoài phạm vi) | — | N |
| **25** | Trợ giúp & hỗ trợ | `/help` | — | — | (nội dung tĩnh; kênh hỗ trợ EXT) | — | L |
| **66** | Trung tâm quản lý thuốc | `/medications` | `medication.adherence` | medications | `GET /members/{memberId}/medication-adherence` | dose_events | R |
|  |  |  | `medication.list` | medications | `GET /members/{memberId}/medications` | medications, medication_schedules | R |
|  |  |  | `medication.logs` | medications | `GET /members/{memberId}/dose-events` | dose_events | R |
|  |  |  | `medication.setDose` | medications | `PATCH /dose-events/{doseEventId}` | dose_events | R |
| **67** | Thêm thuốc và lịch uống | `/medications/new` | `medication.add` | medications | `POST /members/{memberId}/medications` | medications, medication_schedules | R |
| **68** | Lịch sử uống thuốc | `/medications/history` | `medication.adherence` | medications | `GET /members/{memberId}/medication-adherence` | dose_events | R |
|  |  |  | `medication.list` | medications | `GET /members/{memberId}/medications` | medications, medication_schedules | R |
|  |  |  | `medication.logs` | medications | `GET /members/{memberId}/dose-events` | dose_events | R |
| **69** | Cơ sở y tế đã kết nối | `/care/providers` | `appointment.dataRequests` | access | `GET /me/data-requests` | provider_data_requests | R+X |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
|  |  |  | `(mới)` | — | `GET /me/provider-connections` | — | R |
| **70** | Yêu cầu chia sẻ dữ liệu y tế | `/care/providers/:providerId/data-request` | `appointment.dataRequests` | access | `GET /me/data-requests` | provider_data_requests | R+X |
|  |  |  | `appointment.respondDataRequest` | access | `POST /data-requests/{requestId}/respond` | provider_data_requests, access_grants | R+X |
| **71** | Nhập chỉ số thủ công | `/health/manual` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `health.addManual` | health-data | `POST /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `health.deleteManual` | health-data | `DELETE /measurements/{measurementId}` | health_measurements, measurement_revisions | R |
|  |  |  | `health.listManual` | health-data | `GET /members/{memberId}/measurements` | health_measurements | R |
|  |  |  | `health.updateManual` | health-data | `PATCH /measurements/{measurementId}` | health_measurements, measurement_revisions | R |
| **72** | Báo cáo sức khỏe cá nhân | `/reports/personal` | `health.getLatest` | health-data | `GET /members/{memberId}/vitals/latest` | health_measurements, personal_baselines | R |
|  |  |  | `report.get` | reports | `GET /reports/personal | /reports/family` | (đọc từ health-data, medications, alerts…) | R |
| **73** | Báo cáo sức khỏe gia đình | `/reports/family` | `report.get` | reports | `GET /reports/personal | /reports/family` | (đọc từ health-data, medications, alerts…) | R |
| **74** | Tóm tắt sự kiện cấp cứu | `/emergency/summary` | `emergency.getEvent` | emergency | `GET /emergency/events/current` | emergency_events, emergency_timeline_entries | R |
|  |  |  | `emergency.reset` | emergency | `(bỏ — trạng thái do server quản lý)` | — | — |
|  |  |  | `(mới)` | — | `GET /emergency/events/{eventId}` | — | R |
| **75** | Theo dõi sau khám | `/appointments/:appointmentId/follow-up` | `ScreenGate` | access | `GET /members/{memberId}/access (+ /resources/{kind}/{resourceId}/owner)` | access_grants | S |
|  |  |  | `appointment.doctors` | care-directory | `GET /doctors` | doctors | R |
|  |  |  | `appointment.getAppointment` | appointments | `GET /appointments/{appointmentId}` | appointments | R |
|  |  |  | `appointment.list` | appointments | `GET /appointments` | appointments | R |
|  |  |  | `appointment.providers` | care-directory | `GET /providers` | healthcare_providers | R |
|  |  |  | `(mới)` | — | `GET /appointments/{appointmentId}/follow-up` | — | R |

### 2.1 Component dùng chung

| Component | Service hiện tại | Endpoint |
|---|---|---|
| `ScreenGate` | `access.getAccess`, `access.resolveOwner` | `GET /members/{memberId}/access`; `GET /resources/{kind}/{resourceId}/owner` |
| `AppHeader` | `notification.list` | `GET /notifications` |
| `PersonSwitcher` | `family.listMembers` | `GET /family/members` |
| `PermissionDenied` | `family.listAccessRequests`, `family.listMembers`, `useAccess.requestAccess` | `GET /access-requests`; `GET /family/members`; `POST /members/{memberId}/access-requests` |

### 2.2 Phụ thuộc bên ngoài (X)

| Service | Phụ thuộc |
|---|---|
| `appointment.book` | HIS/bệnh viện xác nhận (EXT) — MVP để pending |
| `appointment.reschedule` | HIS (EXT) |
| `appointment.dataRequests` | yêu cầu đến từ cơ sở y tế (EXT) — MVP chỉ có dữ liệu do PUSO nhập |
| `appointment.respondDataRequest` | giao dữ liệu cho cơ sở y tế (EXT) |
| `device.pairNew` | BLE/GATT PUSO Watch (EXT) |
| `device.connect` | BLE (EXT) |
| `device.calibrate` | quy trình hiệu chuẩn phần cứng (EXT) |
| `device.startFirmwareUpdate` | OTA firmware (EXT) |
| `emergency.activate` | SMS/push (EXT); điều phối 115 không hỗ trợ |
| `auth.register` | SMS OTP (EXT) |
| `auth.verifyOtp` | SMS OTP (EXT) |
| `risk.get` | mô hình đã thẩm định (EXT) — trả not_available |
| `useChat` | LLM provider (EXT) |
| `ai.getInsight` | LLM/template đã duyệt |

## 3. Thay đổi hành vi bắt buộc khi chuyển từ mock sang API

| # | Màn | Mock hiện tại | Khi có backend | Lý do |
|---|---|---|---|---|
| C1 | 12c | Người xem (con) bật/tắt scope **của cha mẹ** trên màn quyền chia sẻ | Màn 12c xem từ phía người xem là **chỉ đọc** + nút "Xin thêm quyền"; chủ dữ liệu sửa qua `PUT /me/grants/users/{id}` (12c mở từ góc nhìn chủ dữ liệu hoặc 21a) | Chỉ chủ dữ liệu cấp quyền (AUTHORIZATION_MATRIX) — giao diện giữ nguyên bố cục, chỉ đổi trạng thái nút |
| C2 | 21a, 70 | Trả lời yêu cầu dữ liệu của bệnh viện cho người đang được xem | Chỉ trả lời yêu cầu về **dữ liệu của chính mình** | Như trên |
| C3 | 71, 66, 67, 12d, 15e | Người có scope đọc cũng ghi được | Ghi cho người khác cần grant `read_write` **[CẦN XÁC NHẬN]**; thiếu → 403 → UI hiện thông báo hiện có | Tách quyền đọc/ghi |
| C4 | 02c–02f | Dữ liệu onboarding không được lưu | `PATCH /me`, `PUT /me/health-profile`, `PUT /me/medical-history`, `PUT /me/consents/{purpose}` từng bước | Dữ liệu thật |
| C5 | 02b | Mã demo `123456` | OTP thật qua SMS (EXT); dev dùng log | Không giả lập thành công |
| C6 | 13, 13a, 13b, 74 | Sự kiện SOS singleton, `reset()` | Sự kiện có `id`, trạng thái do server quản lý; `emergency.reset` bị bỏ | Timeline trung thực, nhiều sự kiện |
| C7 | 08, 08a | Chat không có id hội thoại, lưu sessionStorage | `POST /ai/conversations` rồi gửi tin; lịch sử từ server có thời hạn | Kiểm soát dữ liệu |
| C8 | 15c, 15d | Khung giờ hardcode | `GET /doctors/{id}/availability`; `source=none` → UI hướng dẫn liên hệ cơ sở | Không bịa lịch trống |
| C9 | 15e | Lịch đặt xong là "đã xác nhận" | Trạng thái `pending` cho tới khi cơ sở xác nhận (EXT) | Không giả lập thành công |
| C10 | 07, 07a, 05 | Điểm nguy cơ seed | `status: not_available` cho tới khi có model được thẩm định; UI hiện trạng thái trống đã có | Không tự tạo thuật toán lâm sàng |
| C11 | 15, 15b, 15c | Rating seed | `rating: null` → ẩn sao | Không có nguồn thật |
| C12 | 02, 02a | Mật khẩu ≥ 6 (`utils/validation.ts`, mock `auth.login`) | ≥ 8 + kiểm tra mật khẩu phổ biến (server trả 422 nếu < 8) | SECURITY §1.1 |
| C15 | 02 → 02b | Link "Đăng nhập bằng OTP" mở `/register/otp` (màn xác thực của đăng ký); `verifyOtp(code)` không có `challengeId` | `POST /auth/otp/login/start {phone}` → lưu `challengeId` (bộ nhớ/route state, không localStorage) → `POST /auth/otp/verify {challengeId, code}` → TokenResponse. Interface `AuthService.verifyOtp` cần thêm `challengeId`; SĐT chuẩn hóa E.164 trước khi gửi (`0912…` → `+84912…`) | M-6; một màn OTP phục vụ cả đăng ký và đăng nhập |
| C16 | 02, 02b | Lỗi chung | Phân biệt: 401 `INVALID_CREDENTIALS`; 423 `ACCOUNT_LOCKED` + `Retry-After` → gợi ý "Đăng nhập bằng OTP"; 403 `FORBIDDEN` (tài khoản tạm ngưng) → thông báo liên hệ hỗ trợ, không cho thử lại; 202 của `otp/login/start` **không** có nghĩa là SMS đã tới (BD-24) | BD-29, BD-30 |
| C13 | 19, 19a, 19b | Kết nối/hiệu chuẩn/cập nhật firmware giả lập | Thao tác BLE chạy trên app (EXT); backend chỉ nhận báo cáo kết quả | DEVICE_INTEGRATION |
| C14 | toàn app | Nhãn thời gian dựng sẵn | ISO + adapter định dạng | §1 |

## 3.1 Yêu cầu bắt buộc với refresh token (Phase 19.1, audit M-5)

Backend xoay refresh token mỗi lần dùng và coi việc dùng lại token cũ là đánh cắp (thu hồi cả phiên — `SESSION_REVOKED`). Vì vậy `apiClient` **phải**:

1. **Single-flight trong một tab:** chỉ có tối đa một `POST /auth/refresh` đang chạy; mọi request nhận 401 `UNAUTHENTICATED` chờ chung promise đó rồi thử lại **một lần** với access token mới.
2. **Đồng bộ giữa các tab:** cookie refresh dùng chung cho mọi tab. Dùng Web Locks API (`navigator.locks.request('puso-refresh', …)`) để chỉ một tab refresh tại một thời điểm; tab nhận được access token mới phát qua `BroadcastChannel('puso-auth')` để các tab khác dùng luôn (access token chỉ nằm trong bộ nhớ, không localStorage). Trình duyệt không có Web Locks: fallback BroadcastChannel + chờ ngẫu nhiên ngắn, chấp nhận rủi ro nhỏ phải đăng nhập lại.
3. **Không refresh chủ động song song:** nếu refresh trước khi hết hạn (khuyến nghị ~60 s trước `exp`), cũng đi qua cùng lock ở bước 2.
4. **`401 SESSION_REVOKED` (ở bất kỳ endpoint nào, kể cả refresh) → đăng xuất cục bộ ngay:** xóa access token, `queryClient.clear()`, xóa dữ liệu chat, phát `logout` qua BroadcastChannel, chuyển `/welcome`. Không thử refresh lại.
5. **Đăng xuất đồng bộ:** `POST /auth/logout` ở một tab → phát `logout` để mọi tab xóa trạng thái.
6. **Thử lại an toàn:** chỉ tự thử lại sau refresh với request idempotent (GET, PUT, DELETE) hoặc request có `Idempotency-Key`; POST không có key thì báo lỗi cho người dùng thay vì gửi lại ngầm.
7. **403 `FORBIDDEN` khi refresh** (thiếu `X-Requested-With: puso`/Origin sai) là lỗi cấu hình client, không phải hết phiên.

**Không có "grace period" cho token cũ.** Cho phép dùng lại refresh token vừa xoay trong N giây sẽ mở cửa sổ cho kẻ đánh cắp cookie dùng song song với nạn nhân mà không bị phát hiện (THREAT_MODEL, mục refresh). Chỉ xem xét lại khi có dữ liệu thực tế cho thấy lỗi đua giữa tab vẫn xảy ra sau khi đã làm 1–3, và phải kèm phân tích mối đe dọa mới.

## 3.2 Ánh xạ onboarding và hồ sơ (Phase 20, đã có API; frontend vẫn dùng mock tới Phase 29)

Trích từ `src/stores/onboarding.ts`, `HealthProfileSetup.tsx`, `MedicalHistory.tsx`, `InitialConsent.tsx`. Frontend **không** được sửa ở Phase 20; bảng dưới là yêu cầu cho Phase 29.

| Màn | Dữ liệu frontend | API | Chuyển đổi bắt buộc | Ghi chú |
|---|---|---|---|---|
| 02c | `role: 'both' \| 'self' \| 'senior'` | `PATCH /me { usageRole }` | giữ nguyên giá trị (API còn nhận `caregiver`) | Chỉ là tùy chọn trải nghiệm, không phân quyền |
| 02d | `sex: 'Nữ' \| 'Nam'` ("Giới tính sinh học") | `PATCH /me { sex }` | `Nữ`→`female`, `Nam`→`male` | `other` có sẵn nhưng UI chưa có; không suy ra giới tính từ nơi khác |
| 02d | `birthYear` (chỉ **năm**) | `PATCH /me { birthDate }` | **Chưa khớp:** API cần ngày đầy đủ `YYYY-MM-DD`; frontend chỉ thu năm. Không được tự bịa `-01-01`. Cần đổi UI thu ngày sinh (hoặc quyết định sản phẩm về tuổi gần đúng) | Yêu cầu thay đổi frontend, ghi ở PHASE_20_REPORT §Hạn chế |
| 02d | `height` (cm) | `PUT /me/health-profile { heightCm }` | số, 50–250, tối đa 1 chữ số thập phân (UI giới hạn 100–230, chặt hơn) | `PUT` thay toàn bộ: gửi lại mọi trường đã có |
| 02d | `weight` (kg) | — | **Không lưu ở Phase 20**: cân nặng là số đo (`weight` metric) → `POST /members/me/measurements` ở Phase 22 | Giá trị onboarding sẽ ghi như số đo nhập tay |
| 02d | `blood: 'O (Rh+)' … 'Chưa rõ'` | `PUT /me/health-profile { bloodType }` | `O (Rh+)`→`O+`, `A (Rh+)`→`A+`, `B (Rh+)`→`B+`, `AB (Rh+)`→`AB+`, `Chưa rõ`→`unknown` (hoặc bỏ trống = chưa trả lời); nhóm Rh âm có trong API nhưng UI chưa cho chọn | `unknown` ≠ không gửi |
| 02e | `conditions: string[]` (5 nhãn + "Không có bệnh lý nền") | `PUT /me/medical-history { items, noKnownConditions }` | mỗi nhãn → `{ category: 'condition', label }`; "Không có bệnh lý nền" → `noKnownConditions: true` + `items` không có `condition` | Phân biệt "không có" với "chưa trả lời" (`declaration`) |
| 02e | `note` (dị ứng thuốc / lưu ý khác) | cùng API | một mục `{ category: 'allergy' \| 'other', label: <tiêu đề ≤120>, note: <nội dung ≤500> }` | Luôn `self_reported`; UI đã ghi "chưa được cơ sở y tế xác minh" — đúng |
| 02f | `consents.vitals` (bắt buộc) | `PUT /me/consents/device_data` | `{ granted, textVersion }` — `textVersion` lấy từ `GET /me/consents` (hiện `"0"` = bản nháp) | UI phải hiển thị văn bản đúng phiên bản; bản nháp chưa phải văn bản pháp lý |
| 02f | `consents.ai` | `PUT /me/consents/ai_analysis` | như trên | |
| 02f | `consents.sos` | `PUT /me/consents/emergency_location` | như trên | Tên nhãn UI ≠ mã mục đích |
| 02f | "Đồng ý và hoàn tất hồ sơ" | `PATCH /me { onboardingCompleted: true }` | gọi **sau** các bước trên | `Me.onboardingCompletedAt` thay cho cờ cục bộ; chỉ đặt một lần, không hoàn tác |
| 05, 20 | hồ sơ cá nhân | `GET /me`, `GET /me/health-profile`, `GET /me/medical-history` | `null` = chưa cung cấp (không hiển thị như giá trị bình thường); `goals` rỗng = chưa chọn | Hai `GET /me/...` là bổ sung Phase 20 (BD-35) |
| 21 | Yêu cầu xóa tài khoản | `POST /me/deletion-request { currentPassword }` | phải hỏi lại mật khẩu; 401 `INVALID_CREDENTIALS` sai mật khẩu; 429 sau 5 lần sai; 409 đã có yêu cầu | **Sau 202 mọi token bị thu hồi** → UI phải đăng xuất ngay và nói rõ "đã ghi nhận yêu cầu, tài khoản đã khóa truy cập, dữ liệu chưa bị xóa"; đăng nhập lại sẽ bị từ chối; chưa có "hủy yêu cầu" |
| 21a | Quản lý đồng thuận | `GET /me/consents`, `PUT /me/consents/{purpose}`, `GET /me/consents/history` | `granted:false` = **rút** (dừng xử lý từ giờ), không phải xóa dữ liệu; lịch sử giữ nguyên | Phiên bản văn bản đổi → 409, phải hiển thị lại |
| 21b | Ai đã xem dữ liệu của tôi | `GET /me/access-log?from&to&cursor&limit` | `items[]: { at, actorName, actorType, action, scope, outcome }`; `scope` có thể `null`; `nextCursor` mờ đục | Rỗng cho tới khi Phase 21+ ghi `data.*`; rỗng là đúng, không hiển thị như lỗi |

**Định dạng chung:** thời điểm ISO 8601 UTC; ngày `YYYY-MM-DD`; trường nullable luôn có mặt với giá trị `null` ở `GET`; trường `PATCH`/`PUT` không gửi = không đổi (`PATCH`) hoặc xóa (`PUT` hồ sơ/tiền sử). Mọi trường lạ → 422 (`strict`).

## 4. Thứ tự thay mock bằng API

| Bước | Nhóm | Màn | Lý do thứ tự | Phase backend |
|---|---|---|---|---|
| 1 | Auth + `GET /me` | 02, 02a, 02b, 20 | Mọi thứ khác cần token | 19 |
| 2 | Onboarding lưu dữ liệu | 02c–02f | Ít phụ thuộc, tạo dữ liệu nền | 19–20 |
| 3 | Access + family (đọc) | ScreenGate, PersonSwitcher, PermissionDenied, 11, 12, 12c (đọc) | Mọi màn có `memberId` phụ thuộc | 21 |
| 4 | Health data (đọc + nhập tay) | 04, 05, 06–06e, 71 | Lõi giá trị sản phẩm; nhập tay thay được thiết bị khi chưa có tài liệu phần cứng | 22 |
| 5 | Consent + quyền chia sẻ (ghi) | 21, 21a, 21b, 12a, 12b, 12c (ghi), 12d | Cần trước khi mở dữ liệu cho người thân thật | 20–21 |
| 6 | Medications, records | 66–68, 18, 18a, 18b | CRUD rõ ràng | 25 |
| 7 | Alerts, notifications, SOS | 09, 10, 22, AppHeader, 13–13c, 74 | Cần outbox/worker | 24 |
| 8 | Directory + appointments | 14, 15–15f, 75, 69, 70 | Cần dữ liệu danh bạ seed được duyệt | 26 |
| 9 | Reports, programs, goals | 16–17b, 18c, 72, 73 | Đọc tổng hợp từ các module trước | 26 |
| 10 | Devices | 03, 03a–03c, 19–19b | Chặn bởi tài liệu phần cứng (EXT) | 23 |
| 11 | AI + risk | 07, 07a, 08, 08a, insight trên 04/12 | Chặn bởi LLM provider + thẩm định mô hình | 27–28 |
| — | Không cần API | 01, 03c, 23, 25; 24 (ngoài phạm vi) | | |

Mỗi bước: bật `httpServices` cho nhóm đó, chạy lại bộ test hiện có (Vitest 142 test tại thời điểm viết) với MSW giả lập API theo `openapi.yaml`, rồi E2E với backend staging.

## 3.3 Ánh xạ quan hệ gia đình, chia sẻ và yêu cầu (Phase 21, đã có API; frontend vẫn dùng mock tới Phase 29)
- **Lời mời** (`Invitation.tsx` hiện là mock không có token): API không dùng token (BD-38). `POST /family/invitations {phone, direction, relationLabel}` → luôn 202. Màn chấp nhận gọi `POST /family/invitations/{id}/accept` (không body) với phiên của người được mời; từ chối `…/decline`; người mời hủy `DELETE /family/invitations/{id}`. `404` = không phải lời mời của bạn/không tồn tại; `410` = hết hạn; `409` = đã xử lý.
- **Vòng đời quan hệ:** `GET /family/members` (người dùng đầu tiên) / `GET /family/members/{id}`; gỡ `DELETE /family/members/{id}` (hai bên đều gỡ được; thu hồi mọi grant). Chấp nhận **không** cấp quyền: màn phải đưa người dùng sang chọn quyền (`AddMember`/`FamilyPermissions`).
- **Scope và preset:** 10 scope và 5 preset khớp `src/services/access/policy.ts` (`full, summary, alerts, emergency, appointments`). `PUT /me/grants/users/{id} {scopes, level?, expiresAt?}`, `POST …/preset {preset, expiresAt?}` (preset là snapshot), `DELETE /me/grants/{grantId}`; `GET /me/grants`, `GET /members/{id}/access` thay `getAccess`. Chỉ chủ dữ liệu cấp quyền; cần đồng thuận `family_sharing` (403 `CONSENT_REQUIRED` → mở màn đồng thuận).
- **Yêu cầu quyền:** `POST /members/{id}/access-requests`, `GET /access-requests`, `…/approve|decline` (người được hỏi), `…/cancel` (người xin). Duyệt chỉ cấp mức đọc cho scope được duyệt.
- **Yêu cầu dữ liệu từ cơ sở y tế:** `GET /me/data-requests`, `POST /data-requests/{id}/respond`. Chỉ hiển thị trạng thái thật (`pending|approved|partially_approved|declined|expired`); không có “đã gửi”. Yêu cầu chưa thể được tạo từ app.
- **Thu hồi:** hiệu lực ở request kế tiếp; frontend nên xử lý 403 `PERMISSION_DENIED{memberId, scope}` → màn “Không có quyền” + xin quyền; 404 → thành viên không còn hiển thị.
- **Hết hạn/không được phép:** 401 (phiên/tài khoản), 403 (thiếu quyền), 404 (không quan hệ/chủ thể bị khóa), 410 (lời mời/yêu cầu hết hạn).
- **Audit:** `GET /me/access-log` hiển thị mỗi lần người khác đọc dữ liệu của bạn (`data.<tài nguyên>.read`, kèm `scope`) và lần bị từ chối khi họ **có quan hệ**.
- **Đọc thành viên:** `GET /members/{id}/health-profile|medical-history` (scope `vitals` / `records`). `FamilyMember.status`/`device` là `null` tới Phase 22/23 — frontend không được hiển thị số liệu giả.
- **Chưa giải quyết (không bịa):** frontend thu **năm sinh** (02c), API lưu **ngày sinh đầy đủ** — vẫn chênh lệch, xem §3.2; Phase 21 không thêm ngày sinh giả.

## 3.4 Ánh xạ dữ liệu sức khỏe — màn 04, 05, 06–06e, 71 (Phase 22, đã có API; frontend **vẫn dùng mock** tới Phase 29)

> Frontend không được sửa ở Phase 22 và **không** được tuyên bố đã nối API. Bảng này là hợp đồng đã kiểm thử phía backend (`health-reads`, `health-measurements`, `health-access` spec) để Phase 29 nối vào. Màn 04–06e, 71 "có dữ liệu qua API" nghĩa là: mọi lời gọi `health.*` của các màn này có một operation OpenAPI **đã triển khai và có trao đổi 2xx + negative được kiểm chứng hợp đồng**.

### Màn hình → operation

| Màn | Lời gọi frontend hôm nay | Operation backend | Ghi chú dữ liệu |
|---|---|---|---|
| 04 Trang chủ | `health.getLatest(memberId)` | `GET /members/{id}/vitals/latest` | Ba chỉ số nổi bật lấy từ `items[]`; nếu thiếu → hiển thị "thiếu dữ liệu". (`ai.getInsight`, `family.listTasks`… ngoài phạm vi 22) |
| 05 Sức khỏe | `getLatest`, `getSeries`, `listManual` | `…/vitals/latest`, `…/vitals/{metric}/series`, `…/measurements` | `baselines` tùy chọn |
| 06 Huyết áp | `getLatest`, `getSeries('bloodPressure')`, `listManual('bloodPressure')` | `latest`, `series` (`avg`=tâm thu, `avg2`=tâm trương), `measurements?metric=blood_pressure` | cả hai thành phần ở mọi bucket |
| 06a Nhịp tim | như trên với `heartRate` | `metric=heart_rate` | |
| 06b HRV | `hrv` (chỉ thiết bị) | `metric=hrv` | **phải chọn `?variant=rmssd|sdnn`** nếu cả hai có trong khoảng (422 nếu không); không nhập tay |
| 06c SpO₂ | `spo2` | `metric=spo2` | |
| 06d Giấc ngủ | `sleep` | `metric=sleep_duration` (tổng/đêm), `sleep_deep` | chỉ `resolution=day`; ngày = ngày thức dậy |
| 06e Vận động | `activity` | `metric=steps` (và `active_minutes`) | chỉ từ thiết bị; tổng theo ngày/giờ |
| 71 Nhập tay | `addManual/updateManual/deleteManual/listManual` | `POST /members/{id}/measurements` (`Idempotency-Key`), `PATCH|DELETE /measurements/{id}`, `GET …/measurements` | chỉ cho chính mình; người thân (kể cả `read_write`) → 403 (BD-46, xem C3) |
| `ScreenGate` (mọi màn) | `access.*` | `GET /members/{id}/access` (Phase 21) | quyết định hiển thị cổng quyền |

### Ánh xạ tên và dạng dữ liệu

| Frontend | API | Lưu ý |
|---|---|---|
| `MetricKey` `heartRate,bloodPressure,sleep,activity,stress` | `heart_rate, blood_pressure, sleep_duration, steps, stress_index` | bảng chuyển nằm ở lớp service khi nối (Phase 29) |
| `ManualMetric` (7 giá trị) | `blood_pressure, heart_rate, spo2, weight, temperature, glucose, sleep_duration` | khớp danh mục "nhập tay được phép" |
| `Range` `1d|7d|30d|90d` | `from/to` + `resolution`: `1d→hour`, `7d→hour` (hoặc `day`), `30d|90d→day` | giờ ≤ 31 ngày, ngày ≤ 400 ngày; `raw` ≤ 2 ngày |
| `MetricPoint.label` | `t` (ISO UTC) | nhãn do client định dạng theo múi giờ người dùng (`timeZone` trong phản hồi) |
| `MetricPoint.source='manual'` (điểm rỗng) | `manualCount > 0` | điểm gộp có cả nhập tay và thiết bị: dùng `manualCount` vs `count` |
| `ManualMeasurement.measuredAt` `YYYY-MM-DDTHH:mm` (giờ địa phương, **không offset**) | `measuredAt` RFC 3339 **có offset** | client phải đổi theo múi giờ người dùng (API từ chối thời gian không offset) |
| `ManualMeasurement.pulse` | `pulse` (tạo dòng `heart_rate` đi kèm cùng `readingGroupId`) | |
| `ManualMeasurement.context` đường huyết | `context` (`fasting|post_meal|random`) | |
| `LatestVitals` (đối tượng phẳng, `freshnessMin`) | `items[]` theo (metric, variant) + `stale` + `lastSyncAt` | `freshnessMin` = `now − measuredAt`/`lastSyncAt` tính ở client; **chỉ metric có dữ liệu mới có phần tử** |
| Khoảng giá trị `MANUAL_METRICS` | `metric_definitions` (cùng số, đã đối chiếu) | API là hàng rào kỹ thuật; ghi chú tham khảo (`referenceNote`) vẫn ở client, **không** là phán quyết |
| Baseline seed `119/76` | `GET …/baselines` → `status`+`baseline|null` | mặc định `not_available` (chưa có tham số lâm sàng); UI dùng trạng thái `insufficientData` |

### Trạng thái giao diện → phản hồi API

| Trạng thái | Phản hồi | Ghi chú |
|---|---|---|
| Đang tải | (client) | |
| Trống (chưa có số đo) | `latest.items=[]`; series `coverage=0`, mọi `count=0`; `measurements.items=[]` | không bao giờ là số 0 |
| Thiếu một phần | bucket `count=0`, thống kê `null` | UI vẽ khoảng trống |
| Cũ (`outdatedData`) | `items[].stale=true` | ngưỡng tạm thời theo metric (BD-49) |
| Chưa đủ dữ liệu cho baseline | `status:'insufficient_data'|'not_available'` | |
| Chưa kết nối thiết bị | `lastSyncAt=null` + không có `items` thiết bị | `devices` là Phase 23 |
| Bị từ chối | 403 `PERMISSION_DENIED{memberId,scope}` → màn "Không có quyền"; 404 → thành viên không còn hiển thị | |
| Lỗi nhập liệu | 422 `errors[{path,message=code}]` (`OUT_OF_TECHNICAL_RANGE`, `TIMESTAMP_IN_FUTURE`…) | map `path` → trường form |
| Sửa/xóa dòng thiết bị | 409 `NOT_EDITABLE` | |

### Chênh lệch đã biết (không tự bịa)

- **Năm sinh vs ngày sinh đầy đủ (02c / hồ sơ):** frontend nhập **năm** sinh, API `PATCH /me` nhận **ngày** sinh đầy đủ. **Chưa giải quyết**; không bịa ngày sinh. Cần quyết định sản phẩm (đổi form hoặc lưu `birth_year`). Phase 22 không đổi.
- `LatestVitals` phẳng ≠ `items[]` (bảng trên); `Range` ≠ `from/to` — lớp service ở Phase 29 chuyển đổi, không đổi hợp đồng backend.

## 3.5 Ánh xạ cảnh báo, thông báo, SOS, liên hệ và thẻ y tế — màn 09, 10, 13–13c, 20 (liên hệ), 22, 74, AppHeader (Phase 24, đã có API; frontend **vẫn dùng mock** tới Phase 29)

> Không sửa frontend ở Phase 24 và **không** được tuyên bố đã nối API hay "SOS thật". Bảng này là hợp đồng đã kiểm thử phía backend (`alerts`, `notifications`, `emergency-sos`, `queue-priority` spec). **`dispatchStatus` luôn `not_supported`**: PUSO không liên hệ dịch vụ cấp cứu (BD-13); kênh SMS/push không có nhà cung cấp (BD-26). Registry quy tắc cảnh báo **rỗng** (BD-51): `GET /alerts` trả danh sách rỗng cho tới khi chủ sản phẩm và chuyên gia lâm sàng duyệt quy tắc đầu tiên — màn 09 phải hiển thị trạng thái trống như bình thường, không phải lỗi.

### Màn hình → operation

| Màn | Lời gọi frontend hôm nay | Operation backend | Ghi chú |
|---|---|---|---|
| 09 Cảnh báo | `alert.list` | `GET /alerts?memberId&state&severity&cursor&limit` | `memberId` bỏ trống = mình + mọi thành viên đã cấp scope `alerts`; có `nextCursor` mờ đục |
| 10 Chi tiết cảnh báo | `ScreenGate` + `alert.get/markRead/setState` | `GET /alerts/{id}`, `POST /alerts/{id}/read` (204), `PATCH /alerts/{id}` | **chỉ chủ dữ liệu** đổi trạng thái (người thân: 403); 409 `INVALID_STATE_TRANSITION` khi chuyển lùi |
| AppHeader (chuông) / 22 Trung tâm thông báo | `notification.list`, `unreadCount`, `markRead`, `markAllRead` | `GET /notifications?unread&cursor&limit`, `GET /notifications/unread-count` → `{count}`, `POST /notifications/{id}/read` (204), `POST /notifications/read-all` (204) | thông báo của người thân chỉ hiện khi **hiện tại** còn quyền (ẩn ngay khi thu hồi) |
| 22 (cài đặt) | — | `GET/PUT /me/notification-preferences` | `{quietHours:{start,end}|null, channels:{inApp,push,sms}}`; bật `push`/`sms` **không** làm thông báo được gửi ra ngoài (chưa có nhà cung cấp) — UI không được hứa điều đó |
| 13 Khẩn cấp | `emergency.getMedicalCard`, `emergency.start` | `GET /members/{id}/medical-card`, `POST /emergency/events` (`Idempotency-Key`) | `emergency.reset` bị bỏ (trạng thái do server quản lý) |
| 13a Đếm ngược | `emergency.activate`, `emergency.cancel` | `POST …/{id}/activate` (`Idempotency-Key`), `POST …/{id}/cancel`, `PUT …/{id}/location` (204, tùy chọn) | đếm ngược mặc định 3 s; **không có vị trí không chặn kích hoạt** |
| 13b Theo dõi | `emergency.complete`, `emergency.getEvent` | `POST …/{id}/resolve {outcome,note}`, `GET /emergency/events/current`, `GET /emergency/events/{id}` | timeline và `recipients[].channels[]` hiển thị trung thực (xem dưới) |
| 13c Thẻ y tế | `emergency.getMedicalCard` | `GET /members/{id}/medical-card` | người thân cần scope `sos`; bệnh nền/dị ứng cần thêm `records` |
| 20 / cài đặt SOS | — | `GET/PUT /me/emergency-contacts` | thay cả danh sách (≤ 5) |
| 74 Tóm tắt | `emergency.getEvent` | `GET /emergency/events/{id}` | sự kiện đã kết thúc còn đọc được 24 giờ với người nhận |
| Người nhận SOS (mới) | — | `POST /emergency/events/{id}/acknowledge` | **cộng thêm ngoài hợp đồng (BD-57), cần xác nhận** |
| `PUT /me/push-tokens/{token}` | — | **chưa triển khai** | không có nhà cung cấp push |

### Ánh xạ tên và dạng dữ liệu

| Frontend | API | Lưu ý |
|---|---|---|
| `AlertState` `new, acknowledged, followUp, resolved` | `new, acknowledged, follow_up, resolved` | `followUp ↔ follow_up` ở lớp service (Phase 29) |
| (tài liệu thiết kế: `completed`) `EmergencyEvent.state: idle|countdown|active|cancelled|completed` | `status: countdown|active|cancelled|resolved` | `completed ↔ resolved`; `idle` = không có sự kiện mở (`GET …/current` ⇒ 404) |
| `AlertSeverity` `attention|urgent` | `info|attention|urgent` | `info` mới; quy đổi từ 5 mức của quy tắc (BD-57) |
| `Alert.detail`, `suggestedActions: string[]` | `body`, `suggestedActions[{code,label}]` | văn bản là **lời đã duyệt của quy tắc**, không do client/AI sinh |
| `Alert.timeLabel`, `readingLabel` | `createdAt`, `windowFrom/windowTo`, `metric` | client tự định dạng; không có giá trị đo trong thông báo |
| `Notification.category` `alert|appointment|device|medication|system` | `type` = mã mẫu (`emergency.sos_activated`, `alert.new`, `security.refresh_reuse`) + `priority normal|high|emergency` | `linkTo` ↔ `link`; `timeLabel` tính ở client; `about` ↔ `memberId` |
| `EmergencyEvent.timeline[{time,text}]` | `timeline[{at,type,detail}]` | client tự dựng câu chữ từ `type`; **không** dựng câu "đã gọi cấp cứu" |
| `MedicalCardData` (`age`, `sex`, `bloodType: string`, `medications: string[]`, `contact` đơn) | `birthDate` (tuổi tính ở client), **không có `sex` trong thẻ** (hợp đồng không có), `bloodType: string|null`, `medications: [{name,dose}]` (hiện `[]`), `emergencyContacts[]`, `conditions[]`, `allergies[]`, `redacted[]`, `medicalHistoryDeclaration` | thuốc rỗng cho tới Phase 25 — UI hiện "chưa có dữ liệu", **không** bịa; mọi giá trị là **tự khai** |

### Trạng thái giao diện → phản hồi API

| Trạng thái | Phản hồi | Ghi chú |
|---|---|---|
| Đang tải | (client) | |
| Trống | `alerts.items=[]`, `notifications.items=[]`, `contacts.items=[]` | alerts rỗng là **bình thường** (registry rỗng) |
| Bị từ chối | 403 `PERMISSION_DENIED{memberId,scope}` (người thân thiếu scope/đã thu hồi); 404 (không liên quan/không tồn tại — cùng phản hồi) | màn "Không có quyền" / thành viên không hiển thị |
| Chưa có SOS đang mở | `GET …/current` ⇒ 404 | không phải lỗi |
| Đã có SOS mở | `POST /emergency/events` ⇒ 409 `CONFLICT` | điều hướng tới sự kiện hiện có |
| Chuyển trạng thái sai | 409 `INVALID_STATE_TRANSITION` | |
| Thiếu vị trí | `location: null`; `PUT …/location` không có đồng thuận ⇒ 403 `CONSENT_REQUIRED{purpose:'emergency_location'}` | **không chặn** kích hoạt; rút đồng thuận xóa vị trí đã lưu |
| Kênh không khả dụng | `recipients[].channels[{channel:'sms',status:'not_supported'}]`, timeline `contact_notify_failed` + `detail:'sms_not_supported'` (chỉ chủ thấy `detail`) | UI nói thẳng "chưa gửi được"; **không** hiện "đã gửi" |
| Người nhận chưa xác nhận | không có `contact_acknowledged` | |
| Lỗi nhập liệu | 422 `errors[{path,message}]` (liên hệ trùng số/quá 5/số của chính mình; tọa độ ngoài biên; `trigger:'device'`) | |
| Tài khoản bị đình chỉ/chờ xóa | 401/403 | |

### Chênh lệch đã biết (không tự bịa)
- Màn 13/13c hiện có `sex` và `contact` đơn; thẻ API không có `sex` và trả danh sách liên hệ — cần quyết định sản phẩm (thêm vào hợp đồng hay đổi màn). Phase 24 không đổi.
- `trigger: 'device'` (SOS từ PUSO Watch) ⇒ 422 cho tới khi Phase 23 mở lại.
- Frontend `Notification.category` có `appointment|device|medication` — nhóm `medication` có từ Phase 25 (nhắc uống in-app); `appointment` (Phase 26) và `device` (Phase 23, hoãn) chưa có.


---

## Phase 25 — Thuốc, hồ sơ y tế và tệp (màn 66–68, 18, 18a, 18b)

> **Sẵn sàng hợp đồng ≠ đã kết nối giao diện.** 11 thao tác bên dưới đã được triển khai và kiểm chứng ở backend; **frontend vẫn dùng dịch vụ mô phỏng** (`mockServices`) và không bị sửa trong Phase 25. Tích hợp thật là Phase 29. Các cột "khác biệt" là việc adapter/giao diện phải xử lý khi đó — không phải việc đã làm.

### Thao tác đã triển khai
`GET|POST /members/{memberId}/medications` • `PATCH /medications/{id}` • `GET /members/{memberId}/dose-events` • `PATCH /dose-events/{id}` • `GET /members/{memberId}/medication-adherence` • `GET|POST /members/{memberId}/records` • `GET /records/{id}` • `POST /members/{memberId}/records/uploads` • `GET /records/{id}/file`.

### Ánh xạ theo màn hình

| Màn | Hành vi giao diện | Gọi API | Ghi chú / khác biệt phải xử lý khi tích hợp |
|---|---|---|---|
| **66** Trung tâm thuốc | Danh sách thuốc, liều hôm nay, tỷ lệ tuân thủ, đánh dấu đã uống | `medication.list` → `GET …/medications?active=true`; `medication.logs` → `GET …/dose-events?date=` (mặc định hôm nay theo múi giờ người dùng); `medication.setDose` → `PATCH /dose-events/{id}` `{status:'taken'|'skipped'|'scheduled', takenAt?}`; `medication.adherence` → `GET …/medication-adherence` | Frontend `DoseStatus = pending|taken|missed` ↔ API `scheduled|taken|skipped|missed` (**`pending` ↔ `scheduled`; UI chưa có "bỏ qua"**). Giao diện **không được** đặt `missed` (409/422). Đánh dấu "chưa uống" = `scheduled` chỉ được khi còn trong cửa sổ xác nhận (409 sau đó). Liều chưa tới hạn > 60 phút ⇒ 409 `INVALID_STATE_TRANSITION` (UI nên làm mờ nút). Người nhà (grant `meds`) **chỉ xem**: nút ghi phải ẩn, nếu không sẽ nhận 403 |
| **67** Thêm thuốc | Tên, liều, **một** giờ nhắc, "Thời điểm dùng" (Trước/Sau ăn), "Áp dụng cho" thành viên | `medication.add` → `POST …/medications` (header `Idempotency-Key`) `{name, dose?, instructions?, times:[HH:MM…], startDate?, endDate?}` | `slot` → `times:[slot]` (API cho tới 12 mốc/ngày — UI chỉ một); `mealNote` → `instructions`; **`purpose` không có trường API** (bị bỏ/ghi vào `instructions` nếu sản phẩm muốn); `dose` là **một chuỗi tự do** (không tách hàm lượng/đơn vị). **"Áp dụng cho thành viên khác" không dùng được:** API chỉ cho chủ tạo (BD-46/BD-60) ⇒ 403/404 — cần quyết định sản phẩm (BD-11) hoặc ẩn lựa chọn. Lịch chỉ hằng ngày |
| **68** Lịch sử uống | Lịch sử liều + tỷ lệ | `GET …/dose-events?from=&to=` (tối đa 92 ngày) + `…/medication-adherence` | Khung mặc định 14 ngày lịch địa phương. `MedicationAdherence {takenDoses,totalDoses}` ↔ `taken` và **`scheduled` (= taken + missed, KHÔNG phải tổng mọi liều)**; UI không được hiển thị "x/y liều" như thể y là mọi liều đã hẹn. `rate` có thể `null` (chưa đủ dữ liệu) — hiển thị "Chưa có dữ liệu", **không** "0%". Hiển thị `skipped`, `unconfirmed`, `pending`, `upcoming` để giải thích con số; `formula` là câu chữ chuẩn. Không có ngưỡng "tốt/kém" |
| **18** Hồ sơ y tế | Danh sách hồ sơ + lọc loại | `record.list` → `GET …/records?type=&cursor=&limit=` (mới nhất trước, phân trang con trỏ) | `kind` ↔ `type` (API thêm `other`); `provider` ↔ `providerName` (nullable); `dateLabel` ← `recordedAt` (client định dạng); `summary` nullable. Thành viên khác cần `records`; thiếu ⇒ 403 `PERMISSION_DENIED{memberId,scope:'records'}`; không liên quan ⇒ 404 |
| **18a** Chi tiết hồ sơ | Chi tiết + mở tệp | `record.get` → `GET /records/{id}`; mở tệp → `GET /records/{id}/file` | `file.scanStatus` ∈ `pending|clean|infected|failed`. **Giao diện cần 4 trạng thái mà mock chưa có:** *đang kiểm tra* (409 `FILE_NOT_READY` khi xin URL — cho phép "thử lại sau"), *đã chặn* (410 `FILE_BLOCKED` cho `infected`/`failed` — nói thẳng "tệp bị chặn", không tải), *sẵn sàng* (200 → `{url,expiresAt}`; mở ngay, URL sống **60 s**, ép tải xuống), *kho tệp lỗi* (503 `STORAGE_UNAVAILABLE`). Không cache URL. `origin` luôn `user_upload` + `verification: unverified` ⇒ hiển thị "do bạn tải lên, chưa xác minh" |
| **18b** Tải lên | Chọn loại, đặt tên, **chọn tệp**, "Hồ sơ của" | 3 bước: `POST …/records/uploads` `{fileName,mime,size}` → `PUT {uploadUrl}` thẳng tới object storage với **đúng** `headers` và đúng số byte → `POST …/records` `{fileId,type,title,recordedAt?,providerName?}` (`Idempotency-Key`) | Mock hiện chỉ nhận `title` (không có tệp, thông báo "mô phỏng"). Khi tích hợp: bộ chọn tệp thật, thanh tiến độ cho bước PUT (chỉ client đo được), 413 (>15 MiB)/415 (không phải PDF/JPEG/PNG)/422/429 (`Retry-After`) với thông báo riêng, và sau tạo hồ sơ hiển thị "đang kiểm tra" (scan bất đồng bộ, vài giây). PUT thất bại/hết hạn (300 s) ⇒ xin vé mới. "Hồ sơ của thành viên khác" **không** dùng được (chỉ chủ ghi — BD-46/62) |
| **13/13c** Thẻ y tế | Thuốc đang dùng | `GET /members/{id}/medical-card` | `medications: [{name,dose}]` chỉ thuốc đang dùng; người khác cần `meds` (thiếu ⇒ `[]` + `redacted:['meds']`; UI phải phân biệt "không có thuốc" với "bạn không được xem") |

### Trạng thái giao diện → phản hồi API (Phase 25)

| Trạng thái | Phản hồi | Ghi chú |
|---|---|---|
| Danh sách thuốc / liều / hồ sơ trống | `items: []` (hồ sơ: `page.nextCursor: null`) | bình thường |
| Chưa có đủ dữ liệu tuân thủ | `rate: null`, `scheduled: 0` | không phải lỗi, không phải 0% |
| Bị từ chối | 403 `PERMISSION_DENIED{memberId,scope}` / 404 (cùng phản hồi cho id không tồn tại và của người khác) | |
| Dữ liệu không hợp lệ | 422 `errors[{path,message}]` (giờ không `HH:MM`, trùng giờ, ngày không có thật, `endDate < startDate`, trường lạ) | |
| Thao tác liều sai | 409 `INVALID_STATE_TRANSITION` (chưa tới hạn; trả về `scheduled` quá hạn; thuốc đã ngừng đổi lịch) | |
| Giới hạn | 409 `LIMIT_REACHED` (50 thuốc đang dùng); 429 `RATE_LIMITED` (+`Retry-After`) khi quá 20 upload chưa hoàn tất/giờ | |
| Tệp chưa tải lên / sai kích thước / hết hạn hoàn tất | 409 `FILE_NOT_UPLOADED` | xin vé mới |
| Tệp đã dùng cho hồ sơ khác | 409 `CONFLICT` | |
| Tệp đang kiểm tra | 409 `FILE_NOT_READY` (khi xin URL) | |
| Tệp bị chặn | 410 `FILE_BLOCKED` | không có URL |
| Kho tệp/antivirus không sẵn sàng | 503 `STORAGE_UNAVAILABLE` (khi upload/hoàn tất/tải); quét chậm ⇒ hồ sơ ở `pending` | UI nói thẳng, không giả vờ thành công |
| URL tải/tải lên hết hạn | do object storage trả (403) ⇒ xin lại URL mới | |

### Chênh lệch đã biết (không tự bịa)
- Frontend cho thêm thuốc/tài liệu **cho thành viên khác** (màn 67, 18b); backend chỉ cho chủ (BD-46, BD-60, BD-62). Cần quyết định sản phẩm (BD-11) — Phase 25 không mở rộng.
- Không có thao tác **sửa/xóa hồ sơ** hoặc **gỡ tệp** trong hợp đồng gốc (BD-62): giao diện không nên hiển thị nút xóa/sửa hồ sơ.
- Không có lịch theo thứ trong tuần/mỗi N ngày/khi cần (BD-60); `purpose` của thuốc không có trường.
- Thông báo nhắc uống thuộc nhóm `medication` (in-app) — frontend `Notification.category` đã có giá trị này.

## Phase 26 — Danh bạ, lịch hẹn, báo cáo, chương trình, mục tiêu (màn 14–17b, 18c, 69, 70, 72–75)

> **Sẵn sàng hợp đồng ≠ đã kết nối giao diện.** 31 thao tác dưới đây đã được triển khai và kiểm chứng ở backend; **frontend vẫn dùng dịch vụ giả lập** (bản RC `ee7f3eb` đóng băng). Nối API là Phase 29.

| Thao tác | Màn hình |
|---|---|
| `GET /providers`, `GET /providers/{id}` | 04, 14, 15, 15a, 15b, 69 |
| `GET /doctors`, `GET /doctors/{id}`, `GET /doctors/{id}/availability` | 04, 14, 15b–15e, 75 |
| `GET/POST /appointments`, `GET/PATCH /appointments/{id}`, `POST …/cancel`, `GET …/follow-up` | 04, 12, 14, 15c–15f, 75 |
| `GET /reports/personal`, `GET /reports/family`, `POST /reports`, `GET /reports/{id}` | 18c, 72, 73 |
| `POST /reports/{id}/shares`, `GET /reports/shares`, `DELETE /reports/shares/{id}`, `GET /reports/shared/{token}` (công khai) | 18c |
| `GET /programs`, `GET /programs/{id}`, `POST …/enrollments`, `GET /program-enrollments[/{id}]`, `PATCH …/actions/{actionId}` | 16, 17, 17a, 17b |
| `GET/POST /members/{id}/goals`, `PATCH /goals/{id}`, `POST /goals/{id}/check-ins`, `GET …/weekly-summary` | 16, 16a |
| `GET /me/provider-connections` | 21a, 69 |

### Trạng thái giao diện → phản hồi API (Phase 26)
- **Danh bạ trống** (`items: []`) là trạng thái thật ở production cho tới khi PUSO nhập nguồn đã duyệt: UI cần màn "chưa có cơ sở". `rating` luôn `null`; `distanceKm` `null` khi thiếu tọa độ.
- **Lịch trống**: `availability.source = "none"`, `slots: []` — UI không được hiển thị giờ bịa. Cơ sở `acceptsOnlineBooking=false` không đặt được.
- **Lịch hẹn** luôn bắt đầu `pending` ("đã gửi yêu cầu", không phải "đã xác nhận"); `409 SLOT_TAKEN` ⇒ chọn giờ khác; `follow-up` hiện luôn `source: none`. `shareScopes` khác rỗng ⇒ 422 (frontend cho chọn dữ liệu chia sẻ kèm lịch: **chưa hỗ trợ**, BD-65).
- **Báo cáo**: `excluded[]` liệt kê mục bị lọc vì thiếu quyền (hiển thị, không giấu); `id = 00000000-…` + `snapshot:false` là báo cáo live. Link chia sẻ: `url` **chỉ trả một lần** khi tạo (danh sách trả `null`); chỉ báo cáo cá nhân, chỉ dạng link; hết hạn ⇒ 410.
- **Chương trình**: danh mục rỗng cho tới khi có nội dung được duyệt lâm sàng; đăng ký cần `consentConfirmed:true`.
- Khác biệt so với frontend: ghi chú (`note`) của check-in, `reason` khi đổi/hủy lịch được kiểm tra nhưng **không lưu** (hợp đồng gốc không có trường).

## Phase 27 — Insight và trợ lý (màn 04, 12, 08, 08a)

> **Sẵn sàng hợp đồng ≠ đã kết nối giao diện.** Frontend vẫn dùng mock (`ee7f3eb`); nối API là Phase 29.

| Thao tác | Màn hình | Trạng thái trả về |
|---|---|---|
| `GET /members/{id}/insights/latest` | 04, 12 | `consent_required` / `not_available` (ẩn thẻ) / `insufficient_data` / `available` (+ `basedOn`, `generator`) |
| `POST /ai/conversations` | 08 | 201, hoặc **503 `AI_UNAVAILABLE`** (mặc định hiện nay — UI đã có trạng thái "AI tạm thời không khả dụng"), 403 `CONSENT_REQUIRED` |
| `GET/POST /ai/conversations/{id}/messages`, `DELETE …` | 08, 08a | `safety.flag`: `none`/`refused`/`emergency_redirect`/`redacted`; `generator.kind` cho biết có phải AI hay văn bản cố định |
- Mock hiện cho điểm nguy cơ ở 07/07a và câu trả lời giả ở 08: **không** được chuyển vào backend. Danh sách tin nhắn trả mới nhất trước (UI đảo thứ tự khi hiển thị).

## Phase 28 — Nguy cơ (màn 05, 07, 07a)
| Màn | API | Ghi chú nối (Phase 29) |
|---|---|---|
| 05, 07 | `GET /members/{id}/risk-assessment` | hiển thị theo `status`: `not_available`/`insufficient_data` (+`missingData`)/`withheld_low_confidence`/`consent_required` là trạng thái trung thực, **không** hiển thị điểm/xác suất; `available` chỉ có `category` chữ; 503 ⇒ như "chưa khả dụng"; luôn hiển thị `disclaimer` |
| 07a | `GET /members/{id}/risk-assessment/history` | danh sách rỗng là bình thường; mock có điểm số seed **không** được chuyển sang backend |

## Phase 29 / 29.1 — Trạng thái nối thật của 75 màn (thực đo, không phải kế hoạch)

> **Phase 29.1** nối thêm nhóm `user, health, appointment, program, record, report` và phần mời/quyền/yêu cầu của `family`. Bảng dưới là trạng thái **sau 29.1**; số "trước" (Phase 29) có trong dòng tổng.

Nguồn sự thật: `src/services/index.ts` (`connectedGroups`) + `src/services/http/index.ts`. **Không phải mọi màn đều đã nối.** Cách bật: `VITE_API_MODE=http`. Nhóm đã nối: `auth, consent, access, family (một phần: listMembers/getMember), risk, ai, alert, notification, emergency, medication`. Nhóm **chưa nối** (`user, health, device, appointment, record, report`, phần còn lại của `family`): bản production-build ở chế độ http **từ chối khởi động** trừ khi `VITE_ALLOW_MOCK_GROUPS=true` (bản review: hiện banner "Bản review … dữ liệu mẫu"); phương thức `family` chưa nối ném `NotConnectedError` (không rơi về mock). Lỗi API thật **không bao giờ** được thay bằng dữ liệu mẫu.

Ký hiệu: **R** = Real API (đã chạy với backend thật); **P** = Partially (một phần dữ liệu thật, phần còn lại mock có nhãn); **U** = Explicitly unavailable (UI báo trung thực "chưa khả dụng/chưa kết nối", không dữ liệu giả); **D** = Deferred (backend có hoặc chưa có nhưng frontend chưa nối ở Phase 29; hiện dữ liệu mẫu có nhãn ở bản review, bị chặn ở bản http không bật mock); **D23** = hoãn theo Phase 23 (thiết bị); **L** = Local-only (không cần backend).

| Màn | Tên | TT | Ghi chú thực tế |
|---|---|---|---|
| 01 | Chào mừng | L |  |
| 02 | Đăng nhập | R | `POST /auth/login`; mật khẩu ≥ 8 (C12); E2E thật |
| 02a | Đăng ký | R | `POST /auth/register`; lỗi gốc hiện ra; E2E thật |
| 02b | OTP | R | verify + resend thật; OTP chỉ lấy được từ worker log ở dev |
| 02c | Chọn vai trò | R | `PATCH /me` (usageRole) — lưu khi hoàn tất onboarding (02f) |
| 02d | Hồ sơ sức khỏe cá nhân | R | `PUT /me/health-profile` + cân nặng (`POST /members/me/measurements`); ngày sinh thật |
| 02e | Tiền sử bệnh lý | R | `PUT /me/medical-history`; "Không có bệnh lý nền" → `noKnownConditions` |
| 02f | Đồng thuận dữ liệu | R | `consent.*` (`/me/consents`, version văn bản) |
| 03, 03a, 03b, 03c | Kết nối PUSO Watch | D23 | Phase 23 hoãn; giữ mock |
| 04 | Trang chủ | P | tên/ngày/chỉ số/lịch hẹn thật; **mục việc chăm sóc ẩn** (BD-11 chưa có backend); không nhận định giả |
| 05 | Sức khỏe | R | `health.getLatest` + `record.list`; "Chưa có số đo" khi trống; không "Ổn định" tự bịa |
| 06, 06a–06e | Chi tiết chỉ số | R | `GET /members/{id}/measurements` (series theo giờ/ngày); đường cơ sở chỉ khi `hasBaseline` |
| 07 | Nguy cơ đột quỵ | R | `not_available`/`insufficient_data`/`consent_required`/503 hiển thị trung thực; không điểm/mức giả; E2E thật |
| 07a | Yếu tố nguy cơ & giải thích | R | chỉ banner trạng thái khi không `available` |
| 08 | Trợ lý AI | R | AI_UNAVAILABLE trung thực (nhắc gọi 115); disclaimer do UI hiển thị |
| 08a | Chi tiết hội thoại | R | cùng 08; không có mô hình thật |
| 09 | Cảnh báo | R | `alert.*` |
| 10 | Chi tiết cảnh báo | R |  |
| 11 | Gia đình | R | thành viên/lời mời thật; nút **"Nhắc"** (`POST /members/{id}/nudges`, trong ứng dụng, ≤3/ngày/cặp) chỉ hiện khi người thân đã cấp `care_requests` (Phase 35, BD-102) |
| 12 | Sức khỏe người thân | R | số đo thật qua `access`; ghi chú trung lập |
| 12a | Thêm người thân | R | `POST /family/invitations` (Idempotency-Key, E.164); **không có SMS** — UI nói rõ |
| 12b | Lời mời | R | hộp thư lời mời nhận/gửi: chấp nhận, từ chối, hủy; E2E thật |
| 12c | Quyền chia sẻ | R | chế độ xem của người thân (chỉ đọc) + "Yêu cầu quyền" (`POST /members/{id}/access-requests`); chủ dữ liệu cấp/thu hồi ở 21a; E2E thật |
| 12d | Việc chăm sóc | R | Phase 35 (BD-102): `GET/POST /care-tasks`, `PATCH` (chủ trả lời), `DELETE` (người nhờ rút); loại việc cố định, không văn bản tự do; bật nhận yêu cầu = consent `lifestyle_family_checkin`; E2E thật. Mock không bịa yêu cầu |
| 13 | SOS | R | ghi sự kiện thật; "PUSO không tự gọi cấp cứu — hãy gọi 115"; không điều phối (`dispatchStatus=not_supported`) |
| 13a | Đếm ngược | R |  |
| 13b | Theo dõi phản hồi | R | timeline = ghi nhận + thông báo người liên hệ; không hàm ý cứu hộ |
| 13c | Thẻ y tế khẩn cấp | R | `getMedicalCard` |
| 14 | Chăm sóc | R | lịch hẹn + thư mục cơ sở thật |
| 15, 15a–15f | Bệnh viện, bác sĩ, đặt lịch | R | providers/doctors/availability/appointments thật; yêu cầu luôn `pending`; E2E thật; trường trống (phí, đánh giá, giờ trống) được ẩn |
| 16, 16a, 16b | Kế hoạch & mục tiêu | R | mục tiêu: tạo/ghi nhận/trạng thái/tóm tắt tuần thật; `progress` do máy chủ tính |
| 17, 17a, 17b | Chương trình phòng ngừa | R | chương trình + đăng ký (`consentConfirmed`) + hành động thật; **không có chương trình nào cho tới khi nội dung được duyệt lâm sàng** → EmptyState |
| 18, 18a, 18b | Hồ sơ y tế, tải lên | R | tải lên có vé (PUT lên kho), quét ClamAV, trạng thái pending/clean/infected/failed, tải xuống URL 60 s; 409/410/503 có thông báo riêng; E2E thật (sạch + EICAR) |
| 18c | Chia sẻ báo cáo | R | bản chụp báo cáo cá nhân + liên kết (hiện một lần) + thu hồi; **báo cáo gia đình không chia sẻ bằng liên kết** (422); E2E thật |
| 19, 19a, 19b | Thiết bị | D23 | giữ mock |
| 20 | Cá nhân | R | tên thật, đăng xuất, **đổi mật khẩu** (`PUT /me/password`), **yêu cầu xóa tài khoản** (`POST /me/deletion-request`); E2E đổi mật khẩu |
| 21 | Quyền riêng tư & đồng thuận | R | `consent.*` |
| 21a | Quản lý chia sẻ | R | yêu cầu truy cập đến (cho phép/từ chối), cấp quyền theo mức + thu hồi, yêu cầu dữ liệu từ cơ sở; E2E thật |
| 21b | Lịch sử truy cập | R | `/me/access-log` |
| 22 | Thông báo | R | `notification.*` |
| 23 | Trợ năng | L |  |
| 24 | Gói dịch vụ | U | thanh toán/gói ngoài phạm vi backend: EmptyState trung thực, không lịch sử thanh toán giả |
| 25 | Trợ giúp | L |  |
| 66 | Quản lý thuốc | R | lịch uống + tuân thủ thật; E2E thật |
| 67 | Thêm thuốc | R | `postKeyed` (Idempotency-Key) |
| 68 | Lịch sử uống | R | cửa sổ dose-events −14 ngày … +36 giờ |
| 69 | Cơ sở đã kết nối | R | `/me/provider-connections` |
| 70 | Yêu cầu chia sẻ dữ liệu y tế | R | `/me/data-requests` + duyệt/từ chối; tên cơ sở thật, không "Bác sĩ đã xác thực" giả |
| 71 | Nhập chỉ số thủ công | R | `POST /members/me/measurements` (giờ địa phương→UTC); E2E thật |
| 72, 73 | Báo cáo cá nhân / gia đình | R | `GET /reports/personal|family` (30 ngày); phần không được chia sẻ → `excluded[]` |
| 74 | Tóm tắt cấp cứu | R |  |
| 75 | Theo dõi sau khám | R | `GET /appointments/{id}/follow-up`; không hướng dẫn thuốc giả |

**Tổng 75 màn — Phase 29.1 (đếm tự động từ bảng): R 61 · P 2 · U 2 · D 0 · D23 7 · L 3.** Trước 29.1 (Phase 29): R 21 · P 6 · U 4 · D 33 · D23 7 · L 4. D = 0: không còn màn nào bị hoãn tùy tiện; D23 (7 màn) là hoãn hợp lệ (Phase 23, không có thiết bị/wearable thật); U (2) = backend không có (care-task BD-11; thanh toán).

**R nghĩa là adapter thật + trạng thái rỗng/lỗi trung thực.** Có E2E thật riêng (`e2e-real/real.spec.ts`, `e2e-real/phase291.spec.ts`): 02, 02a, 02b, 02f, 07, 08, 12b, 12c, 13, 15d/15e, 18, 18a, 18b, 18c, 20 (mật khẩu), 21a, 66–68, 71 và phiên khi tải lại. Các màn R còn lại được nối qua adapter + kiểm thử đơn vị/kiểu nhưng **chưa có hành trình E2E riêng**.

## Phase 32 — Lifestyle (màn bổ sung L1–L3, ngoài ma trận 75 màn)
| Màn | Service | API | Trạng thái |
|---|---|---|---|
| L1 `/lifestyle` | `lifestyle.overview` | `GET /members/me/lifestyle/overview` | R (6 trụ cột đều đã phát hành (Phase 35); stress/substances/social gắn "Riêng tư") |
| L2 `/lifestyle/:pillar` | `summary`, `listEntries`, `deleteEntry` | `GET …/lifestyle/summary`, `GET …/lifestyle/entries`, `DELETE /lifestyle/entries/{id}` | R (nutrition, activity, sleep; nutrition thêm `updateEntry` → `PATCH /lifestyle/entries/{id}`, nút Sửa `?edit=`) |
| L3 `/lifestyle/:pillar/log` | `consentGranted`, `grantConsent`, `addActivity`, `addSleep`, `addMeal`, `addHabit` (Phase 33), `addStress`, `addRelaxation`, `addSubstance` (Phase 34), `addSocial` (Phase 35) — nhạy cảm; sửa qua `updateEntry` | `GET|PUT /me/consents/lifestyle_self_report`, `POST /members/me/lifestyle/entries` (`Idempotency-Key`) | R (nutrition: bữa ăn + thói quen trong ngày; activity; sleep) |
| L2 (mở rộng Phase 36) `/lifestyle/:pillar` — mục "Mục tiêu của bạn" | `listGoals`, `addGoal`, `updateGoal` | `GET|POST /members/me/lifestyle/goals`, `PATCH /lifestyle/goals/{id}` | R (tiến độ do máy chủ tính từ ghi nhận; `value: null` hiện "chưa ghi nhận", không 0/"chưa đạt"; danh mục đóng; mức do người dùng nhập; E2E thật) |
| L6 `/lifestyle/reminders` | `listReminders`, `addReminder`, `updateReminder`, `deleteReminder` | `GET|POST /lifestyle/reminders`, `PATCH|DELETE /lifestyle/reminders/{id}` | R (chỉ trong ứng dụng; worker thật phát qua thông báo `lifestyle.reminder`, E2E thật; trụ cột riêng tư không bị gọi tên; mock không bịa lịch/tiến độ) |
| L7 `/lifestyle/report` (Phase 37) | `report.lifestyle(memberId, days)`, `report.shareLifestyle(days)` | `GET /reports/personal|family?days&sections=lifestyle,lifestyle_sensitive&memberIds`, `POST /reports` (`sections:['lifestyle']`) + `POST /reports/{id}/shares` | R (số liệu tự khai có nhãn nguồn, thiếu ≠ 0; người thân chỉ thấy nhóm được chia sẻ, thu hồi có hiệu lực ngay; liên kết không có trụ cột riêng tư; E2E thật 2 người dùng) |
| L1 (mở rộng Phase 37) `/lifestyle` | `listGoals('self')`, `medication.adherence('self')` | `GET /members/me/lifestyle/goals`, dữ liệu thuốc có sẵn | R (chỉ số đếm mục tiêu, "đã đạt" tách riêng; thuốc hiển thị lại, không 0%) |
| 12c (mở rộng Phase 37) hồ sơ người thân | liên kết tới L7 khi có scope `lifestyle`/`lifestyle_sensitive` | — | R |
Lối vào: thẻ ở 04 và 05 (chỉ hồ sơ của mình); liên kết "Ghi nhận tự khai" ở 06d/06e (chế độ http). Mock chỉ giữ bộ nhớ tạm rỗng, không số liệu minh họa.

### Phase 38 — độ phủ kiểm thử các màn Lối sống
| Màn | E2E thật | Kiểm giao diện/trợ năng (Phase 38) |
|---|---|---|
| L1 `/lifestyle`, L2 `/lifestyle/:pillar`, L3 `/lifestyle/:pillar/log`, L6 `/lifestyle/reminders`, L7 `/lifestyle/report`, 12 (liên kết L7 cho người thân) | `phase32…phase38` (hành trình tích hợp `phase38`: 6 trụ cột, xóa, mục tiêu, nhắc, báo cáo, người thân theo scope, thu hồi, liên kết) | 0 lỗi bố cục/console ở 390/320 (chữ rất lớn)/đơn giản/tương phản cao; sửa đích chạm chip 48 px và cấp tiêu đề |
Không có thay đổi hợp đồng API; không operation mới (`x-implemented` vẫn 147/154).
