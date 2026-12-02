# REQUIREMENTS TRACEABILITY MATRIX (RTM)

**Nguồn nghiệp vụ:** `PUSO APP UX_UI.docx` (1.829 đoạn, 66 mục I–LXVI) — đã trích xuất và đọc toàn văn ở Phase 10.
Ở các phiên trước tài liệu này không có trong gói đầu vào; lần này tệp có sẵn tại thư mục cha của workspace nên **đã đối chiếu đầy đủ**.
Nguồn bổ trợ: thiết kế Stitch (75 màn hình + `m` Interactive States), `puso_design_system.md`, `puso_developer_handoff_architecture_spec.md`.

**Cập nhật lần cuối:** Phase 15 (Frontend Release Candidate). Trạng thái phản ánh mã nguồn sau Phase 11–14.

## Quy ước

| Cột | Ý nghĩa |
|---|---|
| Ưu tiên | **P1** lõi hành trình (tài liệu đánh dấu [F4]/[LT] hoặc mô tả là "quan trọng nhất"); **P2** bổ sung UX cần thiết ([UX+]); **P3** tương lai ([FUTURE]); **—** ngoài phạm vi mobile app |
| Triển khai | **Fully** = chức năng hoạt động đầy đủ trong phạm vi frontend • **Partial** = có nhưng thiếu một phần yêu cầu • **Missing** = chưa có • **Simulation** = chỉ mô phỏng (cần backend/thiết bị thật để có chức năng thực) • **Deferred** = cố ý hoãn • **Out of scope** = không thuộc mobile app |
| Kiểm thử | **U** = Vitest (unit/component) • **E** = Playwright e2e • **S** = smoke test render mọi route • **—** chưa có test tự động • **M** = kiểm tra thủ công/ảnh chụp |

> Có giao diện **không** đồng nghĩa với có chức năng. Hàng nào chỉ có UI tĩnh/hardcode được ghi Partial hoặc Simulation.

Tóm tắt số lượng ở cuối tài liệu.

---

## 1. Account & Onboarding (mục II.1)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component chính | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-1.1.1 | Đăng nhập điện thoại/email + OTP | P1 | 02, 02a, 02b | `/login`, `/register`, `/register/otp` | Login, Registration, OtpVerification, `auth` service | Simulation | U, E | OTP/SMS thật, xác thực server | Backend Auth (BACKEND_INTEGRATION_PLAN §2) |
| R-1.1.2 | Google/Apple login | P2 | — | — | — | Missing | — | Không có trong Stitch | Deferred tới khi có OAuth backend |
| R-1.1.3 | Passwordless/magic link | P2 | — | — | — | Deferred | — | | Backend |
| R-1.1.4 | Nhận diện thiết bị, quản lý phiên, đăng xuất từ xa | P2 | — | — | — | Missing | — | Không có màn hình Stitch | Deferred; cần session API |
| R-1.1.5 | Khôi phục tài khoản | P2 | — | — | — | Missing | — | | Deferred (backend) |
| R-1.1.6 | Đăng xuất | P1 | 20 | `/profile` | Profile | Fully | E | | — |
| R-1.1.7 | Hết phiên (session expired) | P1 | m | mọi route bảo vệ | router guard, DemoState `sessionExpired` | Partial | U, E | Token thật | Guard chuyển về `/welcome`; backend phát hành token |
| R-1.2.1 | Health onboarding: họ tên, ngày sinh, giới tính, chiều cao, cân nặng, BMI | P1 | 02d | `/onboarding/profile` | HealthProfileSetup | Partial | S | Chỉ giữ trong bộ nhớ, chưa ghi hồ sơ | Lưu hồ sơ qua `user.updateProfile` khi có backend |
| R-1.2.2 | Tiền sử bệnh (đột quỵ, THA, ĐTĐ, mỡ máu, tim mạch, AF), thuốc, dị ứng, tiền sử gia đình, lối sống | P1 | 02e | `/onboarding/history` | MedicalHistory | Partial | S | Thiếu trường hút thuốc/rượu bia/giấc ngủ/chế độ ăn | Bổ sung khi chốt form với nghiệp vụ |
| R-1.2.3 | Chọn vai trò (tự theo dõi/người chăm sóc) | P1 | 02c | `/onboarding/role` | RoleSelection | Fully | S | | — |
| R-1.3.1 | Consent tách riêng từng mục, không "Accept all" | P1 | 02f, 21a | `/onboarding/consent`, `/settings/privacy/sharing` | InitialConsent, DataSharing, ConsentControl | Fully | U, S | | — |
| R-1.3.2 | Consent Watch, Bluetooth, Notification, Location, AI, Family, Hospital, Emergency | P1 | 02f, 21a | như trên | `consent` service | Partial | U | Location/Notification/Insurance/Research chưa tách riêng | Bổ sung mục consent khi có danh mục chính thức |

## 2. Device Center (mục III)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-2.1 | Pairing: quét, ghép, xác nhận mã, kiểm tra kết nối | P1 | 03, 03a, 03b, 03c | `/onboarding/watch`, `/devices/scan`, `/devices/pair`, `/devices/success` | ConnectWatch, BluetoothScanning, PairingConfirmation | Simulation | E, S | Web Bluetooth/SDK thật | Chỉ khả thi với native app/SDK |
| R-2.2 | Trạng thái thiết bị: kết nối, pin, lần đồng bộ, firmware, cảm biến | P1 | 19 | `/devices` | DeviceManagement | Simulation | S | Dữ liệu thiết bị thật | Device API |
| R-2.3 | Quản lý: đổi tên, hủy ghép, thay thế, chuyển sở hữu, tìm thiết bị, reset | P2 | 19 | `/devices` | DeviceManagement | Partial | S | Đổi tên/chuyển sở hữu/tìm thiết bị chưa có | Deferred (cần device API) |
| R-2.4 | Chẩn đoán, cập nhật firmware | P2 | 19a, 19b | `/devices/diagnostics`, `/devices/firmware` | DeviceDiagnostics, FirmwareUpdate | Simulation | S | OTA thật | Device API |
| R-2.5 | Device health: lỏng/chặt, không tiếp xúc da, pin yếu, gián đoạn dữ liệu | P2 | m, 04, 05 | — | NoticeBanner + DemoState | Simulation | U | Tín hiệu cảm biến thật | Data Quality Engine (backend) |
| R-2.6 | **"No data" không được hiển thị giống "normal"** | P1 | 04, 05, 06*, 07 | — | StatusPill `missing`, Home, StrokeRisk | Fully | U, E | | — |

## 3. Home Dashboard (mục IV, LXII)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-3.1 | Health Status Card (ổn định/cần chú ý + câu giải thích) | P1 | 04 | `/home` | Home, StatusPill | Fully | U, E | | — |
| R-3.2 | Daily summary HR/BP/SpO₂/Sleep | P1 | 04 | `/home` | VitalMetricCard | Fully | U | HRV/stress/weight/glucose chỉ ở màn Sức khỏe | Theo thiết kế "không number-first" |
| R-3.3 | Trend summary so với baseline cá nhân | P1 | 04, 05 | `/home`, `/health` | Sparkline, baseline | Fully | S | | — |
| R-3.4 | AI summary + CTA "Xem phân tích" | P1 | 04 | `/home` | AIInsightCard | Fully | U | | Có kiểm soát quyền `insights` |
| R-3.5 | Today's Actions | P1 | 04 | `/home` | CareTaskRow | Fully | U | | — |
| R-3.6 | Người thân có ổn không? | P1 | 04 | `/home` | FamilyMemberRow (đã redact theo quyền) | Fully | U | | — |
| R-3.7 | Lịch sắp tới | P1 | 04 | `/home` | Home | Fully | U | | Lọc theo quyền `appointments` |
| R-3.8 | Chọn người đang xem (Dad/Mom/Tôi) | P1 | 04, 05 | — | PersonSwitcher | Fully | U, E | | Chuyển thành viên không rò rỉ dữ liệu (U) |

## 4. Health Data Center & Trends (mục V, VI)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-4.1 | Mỗi metric: giá trị hiện tại, baseline, khoảng tham chiếu, chất lượng dữ liệu, cập nhật, nguồn đo | P1 | 05, 06–06e | `/health`, `/health/vitals/*` | VitalDetail, HealthOverview | Fully | U, S | | — |
| R-4.2 | Nhịp tim (nghỉ, min/max, khi vận động) | P1 | 06a | `/health/vitals/heartRate` | VitalDetail | Partial | S | Min/max ngày chưa tính từ chuỗi | Tính từ time-series backend |
| R-4.3 | HRV (baseline, 7/30 ngày, giải thích) | P1 | 06b | `/health/vitals/hrv` | VitalDetail | Fully | S | | — |
| R-4.4 | Huyết áp: tâm thu/tâm trương, xu hướng, lịch sử đo, **nhập tay**, **reference-device entry** | P1 | 06, 71 | `/health/vitals/bloodPressure`, `/health/manual` | VitalDetail, ManualEntry | Fully | U, E | Sáng/tối view | Lịch sử đo gồm bản ghi nhập tay có nhãn nguồn |
| R-4.5 | SpO₂ | P1 | 06c | `/health/vitals/spo2` | VitalDetail | Fully | S | | — |
| R-4.6 | Giấc ngủ (thời lượng, giai đoạn, đều đặn) | P1 | 06d | `/health/vitals/sleep` | VitalDetail | Partial | S | Giai đoạn ngủ là số mẫu cố định | Backend sleep staging |
| R-4.7 | Vận động (bước, phút, mục tiêu) | P1 | 06e | `/health/vitals/activity` | VitalDetail | Partial | S | Calories/ít vận động chưa có | Backend |
| R-4.8 | Nhiệt độ (hiện tại, xu hướng, lệch baseline) | P2 | 05, 71 | `/health`, `/health/manual?type=temperature` | HealthOverview, ManualEntry | Partial | U | Không có màn chi tiết riêng trong Stitch | Hiển thị lịch sử nhập tay; không tạo màn mới ngoài Stitch |
| R-4.9 | Cân nặng, đường huyết (khi có dữ liệu) | P2 | 71 | `/health/manual` | ManualEntry | Fully | U, E | Tích hợp thiết bị đo | Chỉ nhập tay, gắn nhãn "Người dùng nhập" |
| R-4.10 | Chọn khoảng thời gian (Hôm nay/7/30 ngày/3 tháng) | P1 | 06* | `/health/vitals/*` | SegmentedControl | Partial | S | 6 tháng/1 năm/Tùy chọn | Thêm khi có dữ liệu dài hạn |
| R-4.11 | Correlation view (overlay nhiều biến) | P2 | — | — | — | Missing | — | Không có trong Stitch | Deferred |
| R-4.12 | Insight card: điều gì thay đổi / vì sao / làm gì / khi nào đi khám / độ tin cậy | P1 | 06*, 10 | — | AIInsightCard, AlertDetail | Fully | S | | — |
| R-4.13 | ECG, lipid, uric acid… | P3 | — | — | — | Out of scope ([FUTURE]) | — | | Đã gỡ mọi đề cập "ECG" khỏi UI để không hứa hẹn sai |

## 5. AI Stroke Risk Engine (mục VII, XLVI)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-5.1 | Risk profile: mức, xu hướng, thay đổi, yếu tố chính, yếu tố bảo vệ, độ đầy đủ dữ liệu, độ tin cậy, cập nhật | P1 | 07, 07a | `/health/risk`, `/health/risk/factors` | StrokeRisk, RiskFactors | Simulation | U, S | Risk engine thật (rule + ML) | Backend Risk Engine; UI không hiển thị xác suất |
| R-5.2 | Không chỉ "một con số to" | P1 | 07 | | StrokeRisk | Fully | M | | — |
| R-5.3 | AI explanation | P1 | 07a | | RiskFactors | Simulation | S | | Backend |
| R-5.4 | What-if simulation | P3 | — | — | — | Out of scope ([FUTURE], cần validation lâm sàng) | — | | — |
| R-5.5 | AI Safety UX: PUSO biết gì / phát hiện gì / không xác định được gì / làm gì / khi nào liên hệ y tế | P1 | 07, 10 | | StrokeRisk (uncertainty), AlertDetail | Fully | M | | — |

## 6. Alert Center (mục VIII)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-6.1 | Danh sách & phân loại cảnh báo | P1 | 09 | `/alerts` | AlertsCenter, AlertCard | Fully | U, E | 5 mức (Normal…Emergency) mới dùng 2 mức | Backend phân loại |
| R-6.2 | Chi tiết: chuyện gì xảy ra / vì sao / làm gì / khi nào cần y tế + CTA đo lại, đặt khám, liên hệ người thân, liên hệ cơ sở y tế | P1 | 10 | `/alerts/:alertId` | AlertDetail | Fully | U, E | | — |
| R-6.3 | Trạng thái xử lý (resolved/unresolved, follow-up) | P1 | 10 | | AlertDetail | Fully | U | | — |
| R-6.4 | Escalation (user → family → provider → emergency) | P2 | — | — | — | Missing | — | Engine phía server | BACKEND_INTEGRATION_PLAN §6 |
| R-6.5 | Deep link từ thông báo → đúng màn hình | P1 | 22 | `/notifications` | NotificationCenter | Fully | U | | Thông báo bị lọc theo quyền |

## 7. Emergency Center (mục IX)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-7.1 | Nút SOS cố định, giữ 3 giây | P1 | 13, header | `/emergency` | EmergencySos, SOSPill | Fully (UI) / Simulation (gửi) | E | | — |
| R-7.2 | Xác nhận + đếm ngược + Hủy | P1 | 13a | `/emergency/countdown` | SosCountdown | Fully | U, E | Tài liệu nêu 10 giây; Stitch dùng 3 giây | Giữ 3 giây theo Stitch (DECISIONS #8, #22) |
| R-7.3 | Danh bạ khẩn cấp | P1 | 13, 13c | | EmergencySos, MedicalCard | Partial | S | Bác sĩ/bệnh viện ưu tiên chưa có | Bổ sung khi có hồ sơ liên hệ |
| R-7.4 | Thẻ y tế khẩn cấp (tên, tuổi, bệnh, dị ứng, thuốc, nhóm máu, liên hệ) | P1 | 13c | `/emergency/medical-card` | MedicalCard | Fully | U | | Thẻ của người thân tuân theo quyền `sos` |
| R-7.5 | Vị trí khẩn cấp (khi có consent) | P2 | 13, 13a | | EmergencySos | Simulation | S | GPS thật | Địa chỉ mẫu, gắn nhãn mô phỏng |
| R-7.6 | Theo dõi trạng thái (đã tạo → báo người thân → bệnh viện → điều phối → đóng) | P1 | 13b | `/emergency/tracking` | SosTracking | Simulation | E | Tích hợp 115/đối tác | Ghi rõ "chưa kết nối 115" |
| R-7.7 | Sau sự kiện: tóm tắt, dòng thời gian | P1 | 74 | `/emergency/summary` | EmergencySummary | Fully | U | | — |
| R-7.8 | Watch trigger / Tap twice | P2 | — | — | — | Missing | — | Cần thiết bị | Deferred |

## 8. Family Monitoring (mục X, XL)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-8.1 | Family Dashboard (trạng thái từng người) | P1 | 11 | `/family` | FamilyDashboard | Fully | U, E | | Trạng thái bị ẩn khi không có quyền `summary` |
| R-8.2 | Thêm/mời/xóa thành viên | P1 | 12a, 12b | `/family/add`, `/family/invite` | AddMember, Invitation | Simulation | U, S | Gửi SMS/lời mời thật; xóa thành viên | Backend Family API |
| R-8.3 | Vai trò (Owner, Parent, Child, Caregiver, Doctor, Emergency contact) | P2 | 02c | | RoleSelection | Partial | — | Chỉ có vai trò của người dùng | Backend RBAC |
| R-8.4 | **Mức quyền: Full / Health summary only / Alerts only / Emergency only / Appointments** | P1 | 12c | `/family/:memberId/permissions` | FamilyPermissions, `access/policy.ts` (PRESETS) | Fully | U, E | | Preset áp dụng tập phạm vi; mô phỏng frontend |
| R-8.5 | **Kiểm soát truy cập nhất quán cho mọi dữ liệu được chia sẻ** (chỉ số, lịch sử, biểu đồ, nguy cơ, AI, cảnh báo, thuốc, lịch sử thuốc, hồ sơ, lịch khám, báo cáo, SOS/vị trí, liên hệ, thiết bị) | P1 | 04–75 | mọi route có dữ liệu thành viên | `services/access/*`, `RequireAccess`, `useAccess`, guarded services, selectors | Fully (mô phỏng frontend) | U (permissions.test.ts), E | Thực thi phía server | BACKEND_INTEGRATION_PLAN §4 — server phải tự kiểm tra |
| R-8.6 | Thu hồi quyền → mọi màn hình cập nhật, xóa cache | P1 | 12c | | `onPermissionChanged` | Fully | U, E | | — |
| R-8.7 | Yêu cầu cấp quyền | P2 | 12, mọi PermissionDenied | | `family.requestAccess`, PermissionDenied | Simulation | U | Gửi yêu cầu thật tới người thân | Backend Notification |
| R-8.8 | Chi tiết người thân: trạng thái, xu hướng, cảnh báo, hoạt động, mục tiêu, lịch hẹn, trạng thái thuốc — không bắt buộc thấy raw data | P1 | 12 | `/family/:memberId` | FamilyMemberDetail | Fully | U, E | | — |
| R-8.9 | Family communication (check-in, nhắn tin, gọi) | P2 | 11, 12 | | `tel:` link, "Nhắc đo" | Partial | S | Nhắn tin/video | Deferred |
| R-8.10 | Care tasks | P1 | 12d | `/family/tasks` | CareTasks | Fully | U | Giao việc cho người khác thật | Backend |

## 9. Unified Health Record (mục XI)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-9.1 | Dòng thời gian & loại hồ sơ | P1 | 18 | `/records` | HealthRecords | Fully | U | | Kiểm soát quyền `records` |
| R-9.2 | Chi tiết hồ sơ | P1 | 18a | `/records/:recordId` | RecordDetail | Fully | U | | Truy cập URL trực tiếp bị chặn nếu không có quyền |
| R-9.3 | Upload tài liệu | P2 | 18b | `/records/upload` | DocumentUpload | Simulation | S | Không xử lý tệp thật | Backend Storage + quét mã độc |
| R-9.4 | OCR, "AI extracted, not verified" | P3 | — | — | — | Out of scope ([FUTURE]) | — | | — |
| R-9.5 | Phân biệt nguồn (xác minh / người dùng / thiết bị) | P1 | 18, 18a | | originLabel | Fully | S | | — |

## 10. Medical AI Assistant (mục XII)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-10.1 | Ask PUSO, giải thích dữ liệu, thuật ngữ, cảnh báo, "hôm nay làm gì" | P1 | 08, 08a | `/ai`, `/ai/conversation` | AiAssistant, AiConversation, `ai.ask` | Simulation | U | LLM thật + guardrail | Câu trả lời từ bảng kiểm soát; không chẩn đoán |
| R-10.2 | AI không trả lời về dữ liệu người thân khi không có quyền | P1 | 08a | | `ai.ask` + access policy | Fully | U | | — |
| R-10.3 | Doctor preparation, voice assistant | P3 | — | — | — | Out of scope ([FUTURE]) | — | | — |

## 11. Health Goal / Prevention Program (mục XIII, XIV)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-11.1 | Thư viện & thiết lập mục tiêu | P1 | 16, 16a | `/plan`, `/plan/goals` | HealthPlan, GoalSetup | Fully | S | | — |
| R-11.2 | Tiến độ, streak, đánh giá tuần | P1 | 16b | `/plan/weekly` | WeeklyProgress | Partial | S | Streak tính từ dữ liệu thật | Backend |
| R-11.3 | Đăng ký chương trình phòng ngừa đột quỵ | P1 | 17, 17a | `/prevention`, `/prevention/enroll` | PreventionProgram, ProgramEnrollment | Fully | U | | — |
| R-11.4 | Dashboard & tiến độ chương trình | P1 | 17b | `/prevention/progress` | ProgramProgress | Partial | S | Báo cáo Baseline→Tháng 3 | Backend |
| R-11.5 | Family participation | P2 | 17b | | | Missing | — | | Deferred |
| R-11.6 | Human coach | P3 | — | — | — | Out of scope | — | | — |

## 12. Care / Hospital Connection (mục XV, XVI)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-12.1 | Tìm bệnh viện, hồ sơ bệnh viện | P1 | 15, 15a | `/care/hospitals`, `/care/hospitals/:providerId` | HospitalDiscovery, HospitalProfile | Fully (dữ liệu mẫu) | S | Dữ liệu thật | Backend directory |
| R-12.2 | Tìm bác sĩ, hồ sơ bác sĩ | P1 | 15b, 15c | `/care/doctors`, `/care/doctors/:doctorId` | DoctorDiscovery, DoctorProfile | Fully (dữ liệu mẫu) | E | | — |
| R-12.3 | Đặt lịch: bác sĩ → người khám → ngày giờ → xác nhận | P1 | 15d, 15e | `/appointments/new/:doctorId`, `/appointments/:id/confirmation` | DateTimePicker, AppointmentConfirmation | Fully (mock) | U, E | Thanh toán | Backend booking |
| R-12.4 | Quản lý, đổi, hủy lịch | P1 | 15f | `/appointments` | AppointmentManagement | Fully (mock) | U, E | | — |
| R-12.5 | Follow-up sau khám | P1 | 75 | `/appointments/:id/follow-up` | FollowUp | Fully (mock) | S | | — |
| R-12.6 | Cơ sở y tế đã kết nối, yêu cầu truy cập, Allow/Decline | P1 | 69, 70 | `/care/providers`, `/care/providers/:providerId/data-request` | ConnectedProviders, DataAccessRequest | Fully (mock) | U | | — |
| R-12.7 | Thời hạn chia sẻ (7/30 ngày/đến khi thu hồi) | P2 | 70, 18c | | | Partial | — | Chọn thời hạn tùy ý | Backend consent expiry |

## 13. Consent, Privacy, Audit (mục XVI.2, LII, LIII)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-13.1 | Global consent center (dữ liệu/ai/mục đích/trạng thái), grant/revoke | P1 | 21, 21a | `/settings/privacy`, `/settings/privacy/sharing` | PrivacyCenter, DataSharing | Fully (mock) | U | | — |
| R-13.2 | Access history / audit log | P1 | 21b | `/settings/privacy/history` | AccessHistory | Simulation | S | Log thật từ server | Backend audit |
| R-13.3 | Tải dữ liệu / xóa dữ liệu | P2 | 21 | | PrivacyCenter | Simulation | S | | Backend; UI nói rõ không xóa thật |

## 14. Notification, Report, Profile/Settings, Support (mục XXII–XXIV, LVII)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-14.1 | Trung tâm thông báo theo loại | P1 | 22 | `/notifications` | NotificationCenter | Fully (mock) | U | Push/SMS/Zalo, giờ yên lặng | Backend Notification Engine |
| R-14.2 | Báo cáo cá nhân | P1 | 72 | `/reports/personal` | PersonalReport | Fully | U | Tuần/tháng/quý/năm | Tạo từ dữ liệu, gồm bản ghi nhập tay |
| R-14.3 | Báo cáo gia đình (chỉ dữ liệu được phép) | P1 | 73 | `/reports/family` | FamilyReport, `report.get('family')` | Fully | U, E | | Tạo động theo quyền |
| R-14.4 | Xuất PDF/CSV/Share link | P2 | 18c | `/reports/share` | ReportSharing | Simulation | S | Tạo tệp/link thật | Backend; UI ghi "mô phỏng" |
| R-14.5 | Hồ sơ cá nhân & cài đặt | P1 | 20 | `/profile` | Profile | Fully | S | | — |
| R-14.6 | Gói dịch vụ | P2 | 24 | `/settings/subscription` | Subscription | Simulation | S | Thanh toán thật | Ngoài phạm vi (không giả lập thanh toán thành công) |
| R-14.7 | Trợ giúp: FAQ, chat, ticket; tách hỗ trợ y tế/kỹ thuật | P2 | 25 | `/help` | HelpSupport | Partial | S | Ticket, tách loại hỗ trợ | Backend support |

## 15. Accessibility cho người lớn tuổi (mục XXV)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-15.1 | Vùng chạm lớn (≥48px) | P1 | tất cả | | Button/IconButton/Switch | Fully | U, M | | — |
| R-15.2 | Large typography mode (Tiêu chuẩn / Lớn / Rất lớn) | P1 | 23 | `/settings/accessibility` | AccessibilitySettings, token rem | Fully | U, E | | Toàn bộ token chữ chuyển sang rem |
| R-15.3 | High contrast mode | P1 | 23 | | `data-high-contrast` CSS | Fully | U, M | | — |
| R-15.4 | Simple mode / Fewer choices / One-primary-CTA | P1 | 23, 04, 05, 06* | | `useSimpleMode`, TrendChart `simple` | Fully | U, E | | Không ẩn cảnh báo, quyền riêng tư, SOS |
| R-15.5 | Voice guidance (đọc to) | P1 | 23, 04, 06*, 10 | | `useSpeech`, ReadAloudButton | Fully (khi trình duyệt hỗ trợ) | U | Giọng tiếng Việt phụ thuộc thiết bị | Fallback khi không hỗ trợ |
| R-15.6 | Voice input | P2 | — | — | — | Missing | — | | Deferred |
| R-15.7 | Reduced animation | P1 | 23 | | `data-reduced-motion` | Fully | M | | — |
| R-15.8 | Xác nhận trước thao tác nguy hiểm | P1 | 13, 12c, 15f, 21, 71 | | ConfirmDialog | Fully | U, E | | — |
| R-15.9 | Ngôn ngữ y khoa tiếng Việt dễ hiểu | P1 | tất cả | | | Fully | M | | Rà soát Phase 14.4 |
| R-15.10 | Offline fallback | P2 | m | | OfflineBanner | Simulation | S | Cache offline thật | Service worker (deferred) |

## 16. Trạng thái màn hình & tiểu tiết (mục LXIV)

| ID | Yêu cầu | Ưu tiên | Screen | Route | Component | Triển khai | Kiểm thử | Còn thiếu | Hướng xử lý |
|---|---|---|---|---|---|---|---|---|---|
| R-16.1 | Loading/Empty/No device/Offline/Stale/Poor signal/Error/**Permission denied**/Insufficient data… | P1 | m + mọi màn | `/dev/states` (DEV) | States.tsx, PermissionDenied, DemoStateSelector | Fully | U, E | Consent/Subscription expired | Thêm khi có backend |
| R-16.2 | Back behavior, confirmation, retry, toast, modal, bottom sheet, skeleton | P1 | tất cả | | | Fully | U, E | Undo | Undo cho thao tác xóa bản ghi nhập tay: dùng xác nhận thay vì undo |
| R-16.3 | Data freshness timestamp | P1 | 04–06 | | | Fully | S | | — |
| R-16.4 | Localization, timezone, unit conversion | P2 | — | | | Partial | — | Chỉ tiếng Việt, đơn vị SI | Deferred |
| R-16.5 | Analytics event tracking | P2 | — | | | Missing | — | | Deferred (cần consent analytics) |

## 17. Ngoài phạm vi mobile app (không triển khai — không tự mở rộng)

| ID | Mục DOCX | Trạng thái | Ghi chú |
|---|---|---|---|
| R-OOS-1 | XVII Health Content/Education | Out of scope | Không có màn hình Stitch |
| R-OOS-2 | XVIII Gamification, XIX ESG | Out of scope | |
| R-OOS-3 | XX Marketplace, XXI Payment Center | Out of scope | Màn 24 chỉ hiển thị gói, không xử lý thanh toán |
| R-OOS-4 | XXVI–XXXVII Hospital CRM / Portal / Doctor Workspace / Analytics / Admin layer | Out of scope | Sản phẩm web riêng |
| R-OOS-5 | XXXVIII Insurance Portal, XXXIX Corporate B2B | Out of scope | |
| R-OOS-6 | XLI Homecare, XLII Pharmacy (phần đặt mua) | Out of scope | Medication Center (66–68) đã có |
| R-OOS-7 | XLIII–XLV Data pipeline, AI Ops, Clinical Governance | Out of scope (backend) | Ghi vào BACKEND_INTEGRATION_PLAN |
| R-OOS-8 | XLVII Data Quality Engine, XLIX Notification Engine | Backend | UI hiển thị nhãn chất lượng dữ liệu |
| R-OOS-9 | LIV Admin Console, LV CMS, LVI internal CRM, LVIII After-sales | Out of scope | |
| R-OOS-10 | L Global search, LI Universal timeline | Deferred | Có tìm kiếm cục bộ trong Hồ sơ y tế và Trợ giúp |
| R-OOS-11 | LIX Security: biometric lock, PIN, screenshot protection | Deferred | Cần native app; ghi trong SECURITY_REVIEW |

---

## Tóm tắt

| Trạng thái | Số yêu cầu |
|---|---|
| Fully implemented (trong phạm vi frontend) | 52 |
| Partially implemented | 21 |
| Simulation only | 20 |
| Missing | 11 |
| Deferred | 4 |
| Out of scope | 16 |
| **Tổng đã đối chiếu** | **124** |

Cách đếm: mỗi hàng là một yêu cầu; hàng ghi "Fully (UI) / Simulation (gửi)" tính là Simulation; "Fully (mock)" tính là Fully vì luồng nghiệp vụ hoàn chỉnh trên dữ liệu mô phỏng nhưng phụ thuộc backend để có dữ liệu thật (xem KNOWN_LIMITATIONS).
