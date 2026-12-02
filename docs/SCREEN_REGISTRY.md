# SCREEN_REGISTRY

Sinh từ `src/app/router/screens.ts` và sự tồn tại của file trang. Tổng: **75 màn hình** (+ bảng *Interactive States* `m` → `/dev/states`, chỉ DEV). Đã triển khai: **75/75**.

Kiểm toán hình ảnh từng màn (so với Stitch, 8 kích thước + cỡ chữ Rất lớn): xem `VISUAL_AUDIT.md`. Mọi route được render trong `src/tests/routes.test.tsx`.

Trạng thái triển khai được suy ra từ file: nếu file trang thiếu, router hiển thị `PendingScreen`.

| ID | Màn hình | Route | File | Tab nav | Trạng thái |
|---|---|---|---|---|---|
| 01 | Chào mừng | `/welcome` | `features/onboarding/pages/Welcome.tsx` | — | ✅ |
| 02 | Đăng nhập | `/login` | `features/auth/pages/Login.tsx` | — | ✅ |
| 02a | Đăng ký tài khoản | `/register` | `features/auth/pages/Registration.tsx` | — | ✅ |
| 02b | Xác thực OTP | `/register/otp` | `features/auth/pages/OtpVerification.tsx` | — | ✅ |
| 02c | Chọn vai trò sử dụng | `/onboarding/role` | `features/onboarding/pages/RoleSelection.tsx` | — | ✅ |
| 02d | Hồ sơ sức khỏe cá nhân | `/onboarding/profile` | `features/onboarding/pages/HealthProfileSetup.tsx` | — | ✅ |
| 02e | Tiền sử bệnh lý | `/onboarding/history` | `features/onboarding/pages/MedicalHistory.tsx` | — | ✅ |
| 02f | Đồng thuận dữ liệu sức khỏe | `/onboarding/consent` | `features/onboarding/pages/InitialConsent.tsx` | — | ✅ |
| 03 | Kết nối PUSO Watch | `/onboarding/watch` | `features/devices/pages/ConnectWatch.tsx` | — | ✅ |
| 03a | Quét Bluetooth | `/devices/scan` | `features/devices/pages/BluetoothScanning.tsx` | — | ✅ |
| 03b | Xác nhận ghép đôi | `/devices/pair` | `features/devices/pages/PairingConfirmation.tsx` | — | ✅ |
| 03c | Kết nối thành công | `/devices/success` | `features/devices/pages/ConnectionSuccess.tsx` | — | ✅ |
| 04 | Trang chủ | `/home` | `features/dashboard/pages/Home.tsx` | home | ✅ |
| 05 | Sức khỏe | `/health` | `features/health/pages/HealthOverview.tsx` | health | ✅ |
| 06 | Chi tiết huyết áp | `/health/vitals/bloodPressure` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 06a | Chi tiết nhịp tim | `/health/vitals/heartRate` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 06b | Chi tiết HRV | `/health/vitals/hrv` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 06c | Chi tiết SpO₂ | `/health/vitals/spo2` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 06d | Phân tích giấc ngủ | `/health/vitals/sleep` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 06e | Chi tiết vận động | `/health/vitals/activity` | `features/health/pages/VitalDetail.tsx` | health | ✅ |
| 07 | Nguy cơ đột quỵ | `/health/risk` | `features/risk/pages/StrokeRisk.tsx` | health | ✅ |
| 07a | Yếu tố nguy cơ & giải thích AI | `/health/risk/factors` | `features/risk/pages/RiskFactors.tsx` | health | ✅ |
| 08 | PUSO AI — Trợ lý sức khỏe | `/ai` | `features/ai/pages/AiAssistant.tsx` | health | ✅ |
| 08a | PUSO AI — Chi tiết hội thoại | `/ai/conversation` | `features/ai/pages/AiConversation.tsx` | health | ✅ |
| 09 | Cảnh báo sức khỏe | `/alerts` | `features/alerts/pages/AlertsCenter.tsx` | health | ✅ |
| 10 | Chi tiết cảnh báo | `/alerts/:alertId` | `features/alerts/pages/AlertDetail.tsx` | health | ✅ |
| 11 | Gia đình | `/family` | `features/family/pages/FamilyDashboard.tsx` | family | ✅ |
| 12 | Sức khỏe người thân | `/family/:memberId` | `features/family/pages/FamilyMemberDetail.tsx` | family | ✅ |
| 12a | Thêm người thân | `/family/add` | `features/family/pages/AddMember.tsx` | family | ✅ |
| 12b | Lời mời gia đình | `/family/invite` | `features/family/pages/Invitation.tsx` | family | ✅ |
| 12c | Quyền chia sẻ gia đình | `/family/:memberId/permissions` | `features/family/pages/FamilyPermissions.tsx` | family | ✅ |
| 12d | Việc chăm sóc gia đình | `/family/tasks` | `features/family/pages/CareTasks.tsx` | family | ✅ |
| 13 | Khẩn cấp SOS | `/emergency` | `features/emergency/pages/EmergencySos.tsx` | — | ✅ |
| 13a | Đếm ngược SOS | `/emergency/countdown` | `features/emergency/pages/SosCountdown.tsx` | — | ✅ |
| 13b | Theo dõi phản hồi SOS | `/emergency/tracking` | `features/emergency/pages/SosTracking.tsx` | — | ✅ |
| 13c | Thẻ y tế khẩn cấp | `/emergency/medical-card` | `features/emergency/pages/MedicalCard.tsx` | — | ✅ |
| 14 | Chăm sóc | `/care` | `features/care/pages/CareServices.tsx` | care | ✅ |
| 15 | Tìm bệnh viện | `/care/hospitals` | `features/appointments/pages/HospitalDiscovery.tsx` | care | ✅ |
| 15a | Thông tin bệnh viện | `/care/hospitals/:providerId` | `features/appointments/pages/HospitalProfile.tsx` | care | ✅ |
| 15b | Tìm bác sĩ | `/care/doctors` | `features/appointments/pages/DoctorDiscovery.tsx` | care | ✅ |
| 15c | Hồ sơ bác sĩ | `/care/doctors/:doctorId` | `features/appointments/pages/DoctorProfile.tsx` | care | ✅ |
| 15d | Chọn ngày giờ khám | `/appointments/new/:doctorId` | `features/appointments/pages/DateTimePicker.tsx` | — | ✅ |
| 15e | Xác nhận lịch khám | `/appointments/:appointmentId/confirmation` | `features/appointments/pages/AppointmentConfirmation.tsx` | — | ✅ |
| 15f | Quản lý lịch khám | `/appointments` | `features/appointments/pages/AppointmentManagement.tsx` | care | ✅ |
| 16 | Kế hoạch sức khỏe cá nhân | `/plan` | `features/prevention/pages/HealthPlan.tsx` | care | ✅ |
| 16a | Thiết lập mục tiêu | `/plan/goals` | `features/prevention/pages/GoalSetup.tsx` | — | ✅ |
| 16b | Tiến độ tuần | `/plan/weekly` | `features/prevention/pages/WeeklyProgress.tsx` | care | ✅ |
| 17 | Chương trình phòng ngừa đột quỵ | `/prevention` | `features/prevention/pages/PreventionProgram.tsx` | care | ✅ |
| 17a | Đăng ký chương trình | `/prevention/enroll` | `features/prevention/pages/ProgramEnrollment.tsx` | — | ✅ |
| 17b | Tiến độ chương trình | `/prevention/progress` | `features/prevention/pages/ProgramProgress.tsx` | care | ✅ |
| 18 | Hồ sơ y tế hợp nhất | `/records` | `features/records/pages/HealthRecords.tsx` | profile | ✅ |
| 18a | Chi tiết hồ sơ y tế | `/records/:recordId` | `features/records/pages/RecordDetail.tsx` | profile | ✅ |
| 18b | Tải lên tài liệu y tế | `/records/upload` | `features/records/pages/DocumentUpload.tsx` | — | ✅ |
| 18c | Chia sẻ báo cáo sức khỏe | `/reports/share` | `features/reports/pages/ReportSharing.tsx` | profile | ✅ |
| 19 | Quản lý thiết bị | `/devices` | `features/devices/pages/DeviceManagement.tsx` | profile | ✅ |
| 19a | Chẩn đoán thiết bị | `/devices/diagnostics` | `features/devices/pages/DeviceDiagnostics.tsx` | profile | ✅ |
| 19b | Cập nhật phần mềm | `/devices/firmware` | `features/devices/pages/FirmwareUpdate.tsx` | — | ✅ |
| 20 | Cá nhân | `/profile` | `features/settings/pages/Profile.tsx` | profile | ✅ |
| 21 | Quyền riêng tư & đồng thuận | `/settings/privacy` | `features/privacy/pages/PrivacyCenter.tsx` | profile | ✅ |
| 21a | Quản lý chia sẻ dữ liệu | `/settings/privacy/sharing` | `features/privacy/pages/DataSharing.tsx` | profile | ✅ |
| 21b | Lịch sử truy cập dữ liệu | `/settings/privacy/history` | `features/privacy/pages/AccessHistory.tsx` | profile | ✅ |
| 22 | Trung tâm thông báo | `/notifications` | `features/notifications/pages/NotificationCenter.tsx` | profile | ✅ |
| 23 | Cài đặt trợ năng | `/settings/accessibility` | `features/settings/pages/AccessibilitySettings.tsx` | profile | ✅ |
| 24 | Quản lý gói dịch vụ | `/settings/subscription` | `features/settings/pages/Subscription.tsx` | profile | ✅ |
| 25 | Trợ giúp & hỗ trợ | `/help` | `features/settings/pages/HelpSupport.tsx` | profile | ✅ |
| 66 | Trung tâm quản lý thuốc | `/medications` | `features/medication/pages/MedicationCenter.tsx` | health | ✅ |
| 67 | Thêm thuốc và lịch uống | `/medications/new` | `features/medication/pages/AddMedication.tsx` | — | ✅ |
| 68 | Lịch sử uống thuốc | `/medications/history` | `features/medication/pages/AdherenceHistory.tsx` | health | ✅ |
| 69 | Cơ sở y tế đã kết nối | `/care/providers` | `features/appointments/pages/ConnectedProviders.tsx` | care | ✅ |
| 70 | Yêu cầu chia sẻ dữ liệu y tế | `/care/providers/:providerId/data-request` | `features/appointments/pages/DataAccessRequest.tsx` | — | ✅ |
| 71 | Nhập chỉ số thủ công | `/health/manual` | `features/health/pages/ManualEntry.tsx` | — | ✅ |
| 72 | Báo cáo sức khỏe cá nhân | `/reports/personal` | `features/reports/pages/PersonalReport.tsx` | profile | ✅ |
| 73 | Báo cáo sức khỏe gia đình | `/reports/family` | `features/reports/pages/FamilyReport.tsx` | profile | ✅ |
| 74 | Tóm tắt sự kiện cấp cứu | `/emergency/summary` | `features/emergency/pages/EmergencySummary.tsx` | — | ✅ |
| 75 | Theo dõi sau khám | `/appointments/:appointmentId/follow-up` | `features/appointments/pages/FollowUp.tsx` | care | ✅ |

Nhóm không có tab = luồng toàn màn hình, ẩn thanh điều hướng (xem `showsNav` trong `AppLayout.tsx`).
