# DECISIONS

Thứ tự ưu tiên khi xung đột: tài liệu nghiệp vụ > Stitch > Design System > Handoff > quyết định kỹ thuật.

1. **Thiếu tài liệu UX_UI (.docx)** — không có trong zip. Dùng Stitch + Handoff làm nguồn; ghi vào README (hạn chế đã biết).
2. **Số liệu Stitch mâu thuẫn Handoff** (vd. HA sáng nay 118/76 vs 128/82). Chọn Handoff làm chuẩn (nền 119/76; mới nhất 128/82), suy ra chênh lệch trong UI để mọi màn hình nhất quán.
3. **Ảnh đại diện từ xa của Stitch** thay bằng avatar chữ cái (không tải tài nguyên ngoài, không dùng ảnh người thật).
4. **TypeScript 5.9** (không phải 7): `typescript-eslint` chưa hỗ trợ TS 7.
5. **Tailwind v3** với đúng token Stitch thay vì v4.
6. **Registry-driven router**: trạng thái triển khai suy ra từ file tồn tại.
7. **Mock DB duy nhất, lưu localStorage**: mô phỏng backend, đặt lại bằng DemoStateSelector.
8. **SOS**: giữ 3 giây (pointer) + lựa chọn xác nhận bằng hộp thoại cho người không thể giữ; luôn có nút hủy; mọi nội dung gắn "mô phỏng".
9. **AI có kiểm soát** bằng từ khóa; không gọi LLM thật, không xác suất đột quỵ.
10. **Đặt lịch**: bác sĩ → chọn người khám → ngày/giờ → xác nhận (`/appointments/draft/confirmation`) → quản lý. Chặn trùng khung giờ; đổi lịch qua `?reschedule=`.
11. **Mật khẩu/OTP demo**: mật khẩu ≥6 ký tự; OTP `123456`.
12. **Tải tệp (18b)** chỉ lưu tên tài liệu; không xử lý tệp thật.
13. **Playwright** dùng Chrome hệ thống khi có (không tải được Chromium trong môi trường build).
14. **`--legacy-peer-deps`** khi cài một số gói do xung đột peer trong môi trường build.
