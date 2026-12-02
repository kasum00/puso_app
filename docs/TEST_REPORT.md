# TEST REPORT — PUSO v2

Chạy trên mã nguồn cuối ngày 03/12/2026 (Windows 11, Node 22, Chrome hệ thống). Số liệu dưới đây là kết quả thực tế của lần chạy cuối, không ước lượng.

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | Đạt (0 lỗi, 0 cảnh báo) |
| `npm run typecheck` | Đạt (TypeScript 5.9 strict) |
| `npm test` (Vitest 5) | **142/142 đạt**, 6 file |
| `npm run build` | Đạt — JS chính 443 KB (139,5 KB gzip), chunk `schemas` (zod) 123 KB (37 KB gzip), CSS 28 KB (6,7 KB gzip), font icon 18 KB |
| `npm run test:e2e` (Playwright 1.65, Chrome) | **11/11 đạt** (~51 giây) |
| `npm run audit:visual` | 825/825 tác vụ chụp/đo, 0 lỗi, 0 lỗi console; 4 màn sửa và đo lại (xem VISUAL_AUDIT.md) |
| `npm ci` (bản sao sạch) | Đạt, 318 gói, không cần `--legacy-peer-deps`, `npm audit`: 0 lỗ hổng tại thời điểm kiểm tra |

## Unit / tích hợp (Vitest, jsdom)
| File | Số test | Nội dung |
|---|---|---|
| `routes.test.tsx` | 84 | Render cả 75 route trong registry (không lỗi console, không màn "đang triển khai", có tiêu đề); URL không tồn tại; tham số sai; chưa đăng nhập bị chuyển hướng; URL trực tiếp bị chặn khi không có quyền |
| `permissions.test.tsx` | 23 | Chính sách (5 mức, mặc định từ chối), service (cho phép/từ chối/thu hồi), route (URL trực tiếp), component (thu hồi khi đang xem, đổi thành viên nhanh, báo cáo loại trừ phạm vi), regex guardrail AI |
| `services.test.ts` + `ui.test.tsx` | 25 | Mock service, validation nhập tay, điều hướng dưới, các thành phần UI |
| `accessibility.test.tsx` | 9 | Token rem, cỡ chữ Rất lớn, biểu đồ/Home chế độ đơn giản, chọn giọng Việt, đọc to (ẩn/đọc/dừng, không có giọng Việt, trình duyệt không hỗ trợ) |
| `icons.test.ts` | 1 | Mọi icon dùng trong mã có trong font rút gọn |

## E2E (Playwright, 390×844)
1. Chưa đăng nhập → chuyển về màn chào
2. Đăng nhập → 5 tab điều hướng
3. Đặt lịch khám: bác sĩ → ngày giờ → xác nhận → có trong quản lý lịch
4. SOS: xác nhận → đếm ngược → hủy, không kích hoạt
5. Thuốc của Bố: đánh dấu liều
6. Không tràn ngang ở các màn chính 390px
7. Nhập tay: lỗi khi sai, lưu đúng, nguồn "Người dùng nhập", sửa, xóa
8. Thu hồi quyền khi đang xem → dữ liệu biến mất, URL trực tiếp bị chặn, tải lại, cấp lại thì hiện
9. Cỡ chữ "Rất lớn" toàn ứng dụng, giữ sau tải lại, không tràn ngang
10. Tải lại và back/forward giữ phiên, đúng màn
11. Đăng xuất xóa dữ liệu đã tải; mở lại URL cũ → màn chào

Chạy song song với `vite preview` đang mở: `PW_BYPASS_LOCK=1 PW_PORT=4174 PW_OUT_DIR=dist-e2e npm run test:e2e`.

## Chưa kiểm thử / giới hạn
- Chưa chạy trên thiết bị thật, Safari/iOS, Firefox; chưa kiểm thử với trình đọc màn hình thật (TalkBack/VoiceOver) — chỉ kiểm tra thuộc tính ARIA trong test.
- Đọc to: kiểm thử bằng `speechSynthesis` giả lập; chất lượng giọng Việt phụ thuộc hệ điều hành.
- Không có kiểm thử backend/API (chưa có backend); mọi kiểm thử chạy trên mock service.
- Không đo hiệu năng trên mạng chậm/thiết bị yếu (chỉ đo kích thước bundle).
