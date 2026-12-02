# DECISIONS

Thứ tự ưu tiên khi xung đột: tài liệu nghiệp vụ > Stitch > Design System > Handoff > quyết định kỹ thuật.

1. **Thiếu tài liệu UX_UI (.docx)** — *(đã giải quyết ở Phase 10)* ban đầu không có; nay đã đọc `PUSO APP UX_UI.docx` và lập REQUIREMENTS_TRACEABILITY_MATRIX.
2. **Số liệu Stitch mâu thuẫn Handoff** (vd. HA sáng nay 118/76 vs 128/82). Chọn Handoff làm chuẩn (nền 119/76; mới nhất 128/82), suy ra chênh lệch trong UI để mọi màn hình nhất quán.
3. **Ảnh đại diện từ xa của Stitch** thay bằng avatar chữ cái (không tải tài nguyên ngoài, không dùng ảnh người thật).
4. **TypeScript 5.9** (không phải 7): `typescript-eslint` chưa hỗ trợ TS 7.
5. **Tailwind v3** với đúng token Stitch thay vì v4.
6. **Registry-driven router**: trạng thái triển khai suy ra từ file tồn tại.
7. **Mock DB duy nhất** mô phỏng backend, đặt lại bằng DemoStateSelector. *(Đổi ở #18: sessionStorage thay vì localStorage.)*
8. **SOS**: giữ 3 giây (pointer) + lựa chọn xác nhận bằng hộp thoại cho người không thể giữ; luôn có nút hủy; mọi nội dung gắn "mô phỏng".
9. **AI có kiểm soát** bằng từ khóa; không gọi LLM thật, không xác suất đột quỵ.
10. **Đặt lịch**: bác sĩ → chọn người khám → ngày/giờ → xác nhận (`/appointments/draft/confirmation`) → quản lý. Chặn trùng khung giờ; đổi lịch qua `?reschedule=`.
11. **Mật khẩu/OTP demo**: mật khẩu ≥6 ký tự; OTP `123456`.
12. **Tải tệp (18b)** chỉ lưu tên tài liệu; không xử lý tệp thật.
13. **Playwright** dùng Chrome hệ thống khi có (không tải được Chromium trong môi trường build).
14. ~~`--legacy-peer-deps`~~ — *thay thế bởi #24*: không còn cần.

## Phase 10–15

15. **Nguồn yêu cầu**: DOCX là nguồn ưu tiên cao nhất; mọi yêu cầu được truy vết trong `REQUIREMENTS_TRACEABILITY_MATRIX.md` với trạng thái Fully/Partial/Missing/Simulation only/Deferred/Out of scope. Không mở rộng sang Hospital CRM/Admin/Marketplace/ESG.
16. **Chính sách quyền tập trung** (`src/services/access/policy.ts`): 10 phạm vi + 5 mức (DOCX X.4), mặc định từ chối, áp dụng ở 4 lớp (route `ScreenGate`, component `useAccess`, service `guard`, selector `redact/filter`). Lỗi quyền dùng `code: 'PERMISSION_DENIED'` để backend thật có thể trả cùng mã. Đây là **mô phỏng**; backend phải thực thi.
17. **Thu hồi quyền = xóa cache**: `onPermissionChanged` xóa truy vấn không hoạt động, reset truy vấn đang hiển thị, xóa chat AI. Đơn giản và an toàn hơn so với vô hiệu hóa chọn lọc theo khóa.
18. **Dữ liệu demo lưu sessionStorage**, không localStorage (dữ liệu sức khỏe không tồn tại lâu trên máy dùng chung). Tùy chọn giao diện vẫn ở localStorage (không nhạy cảm).
19. **Nhập tay 7 chỉ số** (DOCX + Stitch 71 có 4 tab): giao diện dùng chip cho 7 loại thay vì segmented 4 tab để không ẩn chỉ số; giấc ngủ nhập giờ + phút. Validation kỹ thuật dùng chung UI/service; ghi chú tham khảo tách riêng, không chặn lưu, không chẩn đoán.
20. **Cỡ chữ dùng rem**: chuyển token chữ và kích thước icon từ px sang rem để 3 mức Tiêu chuẩn/Lớn/Rất lớn (100/115/130%) thực sự có hiệu lực. Kích thước vùng chạm giữ px tối thiểu.
21. **Đọc to** dùng Web Speech API có sẵn, ưu tiên giọng vi-VN, chỉ đọc khi người dùng bấm, nói rõ khi không có giọng tiếng Việt. Không dùng dịch vụ TTS ngoài (quyền riêng tư).
22. **Đếm ngược SOS 3 giây** (DOCX gợi ý 10 giây): giữ 3 giây như Stitch vì thao tác kích hoạt đã có hai bước (giữ 3 giây hoặc hộp thoại xác nhận) và luôn có nút hủy. Cần duyệt lâm sàng/pháp lý trước khi phát hành.
23. **`useAct().attempt()`**: thao tác chỉ điều hướng/báo thành công khi service thật sự thành công (không giả lập thành công).
24. **Bỏ `--legacy-peer-deps`**: `npm ci` và `npm install` chạy sạch, không ERESOLVE (03/12/2026). Giữ TypeScript 5.9 (typescript-eslint chưa hỗ trợ TS 7). Lockfile giữ nguyên.
25. **Font icon rút gọn**: Material Symbols đầy đủ 4 MB → bản rút gọn ~18 KB chỉ gồm icon đang dùng (`scripts/fonts/subset_icons.py`, test `icons.test.ts` canh gác). Không dùng CDN Google Fonts lúc chạy (quyền riêng tư, offline).
26. **Router export `routes`** để kiểm thử mọi route bằng `createMemoryRouter`; route không tồn tại hiển thị "Không tìm thấy trang" thay vì màn "đang triển khai".
27. **Bản trên tablet/desktop** giữ khung di động tối đa 430px ở giữa (mobile-first theo Stitch); không thiết kế layout desktop riêng.
28. **Kiểm toán hình ảnh tự động có thể chạy tiếp**: mỗi trang có timeout riêng (45 giây, goto/chụp 15 giây), lỗi một trang không chặn cả lượt, tiến độ ghi vào `progress.jsonl` để chạy lại không chụp lại ảnh đã có. So sánh Stitch là đánh giá bằng mắt, không diff pixel (dữ liệu demo khác ảnh minh họa).
29. **Thanh nhập cố định phía dưới neo trên thanh điều hướng** qua biến CSS `--bottom-nav-h` do `BottomNavigation` cập nhật bằng `ResizeObserver` (chiều cao thay đổi theo cỡ chữ) thay vì giá trị px cố định.
