# ARCHITECTURE

## Lớp
```
pages (features/*/pages)  → ghép UI, không chứa logic nghiệp vụ
components (ui, health, charts, layout, navigation) → thuần trình bày, tái sử dụng
hooks/useSvc.ts           → useSvc (đọc, React Query) / useAct (ghi, toast, invalidate)
stores (zustand)          → ui (hồ sơ đang xem, demo state, trợ năng, toast), onboarding, chat
services/interfaces       → 15 hợp đồng: Auth, User, Health, Device, Family, Risk, AI, Alert, Emergency, Appointment, Medication, Record, Report, Consent, Notification
services/mocks           → bản mock đọc/ghi một store duy nhất `useMockDb` (localStorage `puso-demo-db-v1`)
constants/seed.ts         → dữ liệu mẫu chuẩn, nhất quán mọi màn hình
```
Đổi sang backend thật: viết implementation mới của `Services` trong `services/index.ts`; UI không đổi.

## Router
`app/router/screens.ts` là nguồn sự thật cho 75 màn hình. Route sinh từ registry; trang được nạp bằng `import.meta.glob`. Guard đăng nhập dựa vào `db().sessionUserId`. Trang `/dev/states` chỉ có trong DEV.

## Dữ liệu dùng chung
Mọi thay đổi (đặt lịch, uống thuốc, đồng thuận, quyền gia đình, SOS…) ghi vào `useMockDb`; `useAct` invalidate toàn bộ query nên các màn hình khác cập nhật ngay.

## Trạng thái tương tác
`useSvc` áp dụng demo state (loading/error/empty/offline…) trong DEV/test; chọn bằng `DemoStateSelector` (DEV-only) hoặc `/dev/states`.

## An toàn lâm sàng (ràng buộc kiến trúc)
- SOS, gọi, định vị, thông báo: mô phỏng, gắn nhãn; không có tích hợp thật.
- AI: câu trả lời có kiểm soát trong `services/mocks`, luôn nêu không thay thế bác sĩ, không đưa xác suất đột quỵ.
- Thiếu dữ liệu hiển thị là "thiếu dữ liệu", không bao giờ là "ổn".
- Quyền xem dữ liệu gia đình chỉ được mô phỏng ở frontend; backend thật phải thực thi phía server.
