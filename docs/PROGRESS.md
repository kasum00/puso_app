# PROGRESS

- 75/75 màn hình có trang thực (xem SCREEN_REGISTRY.md) + bảng Interactive States (DEV).
- `npm run lint`, `npm run typecheck`/`tsc`, `npm test` (25 test), `npm run build`, `npm run test:e2e` (6 test): đã chạy và đạt.
- QA hình ảnh 390×844: đã chụp từng nhóm màn hình, không tràn ngang.

## Việc còn lại / chưa làm
- Chưa so khớp pixel-perfect từng màn hình với Stitch (đã bám bố cục, màu, chữ, nội dung tiếng Việt).
- Quyền chia sẻ gia đình mới áp dụng cho `vitals` (dashboard, chi tiết, báo cáo) và `records`; các phạm vi `alerts`, `meds`, `sos` chưa chặn ở mọi màn hình.
- Chỉ nhập tay huyết áp; đường huyết/cân nặng/nhiệt độ chưa hỗ trợ.
- Cài đặt "chế độ đơn giản" và "đọc giọng nói" chỉ lưu lựa chọn.
