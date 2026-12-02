# PUSO — Prototype ứng dụng chăm sóc sức khỏe (mobile-first web)

Triển khai từ thiết kế Google Stitch: 75 màn hình + bảng trạng thái tương tác. **Chỉ là prototype; toàn bộ dữ liệu là mô phỏng.**

## Chạy
```
npm install --legacy-peer-deps
npm run dev          # http://localhost:5173 (xem ở khung 390×844)
npm run lint && npm run typecheck && npm test && npm run build
npm run test:e2e     # cần Chrome/Chromium
```
Đăng nhập demo: số điện thoại bất kỳ, mật khẩu ≥ 6 ký tự; OTP `123456`. Khi chạy DEV có nút "Demo: …" góc trên trái để đổi trạng thái (loading, lỗi, ngoại tuyến…) và đặt lại dữ liệu.

## Tài liệu
`docs/`: IMPLEMENTATION_PLAN, SCREEN_REGISTRY, ARCHITECTURE, DESIGN_SYSTEM, DECISIONS, PROGRESS.

## Hạn chế đã biết
- Không phải thiết bị y tế; không chẩn đoán. SOS, cuộc gọi, vị trí, AI, thiết bị Bluetooth đều **mô phỏng**.
- Quyền xem dữ liệu gia đình chỉ mô phỏng ở frontend; backend thật phải thực thi phía server.
- Tài liệu UX_UI (.docx) không có trong gói đầu vào; dùng Stitch + Handoff.
- Không kết nối backend, thanh toán hay dịch vụ bên thứ ba; tải tệp chỉ lưu tên.
- Chưa kiểm thử trên thiết bị thật; xem docs/PROGRESS.md.
