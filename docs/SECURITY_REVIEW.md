# SECURITY REVIEW — PUSO frontend prototype (Phase 14)

> Phạm vi: mã nguồn frontend trong repo này (React SPA + mock service layer). **Đây không phải đánh giá bảo mật toàn diện** và frontend **không phải** ranh giới bảo mật: mọi dữ liệu và kiểm tra quyền chạy trên thiết bị người dùng, ai cũng có thể sửa. Hệ thống thật bắt buộc phải xác thực và phân quyền ở backend (xem `BACKEND_INTEGRATION_PLAN.md`).

Ngày rà soát: 03/12/2026 • Phương pháp: đọc mã, grep có mục tiêu, `npm audit`, kiểm thử tự động (permissions/routes/e2e).

## Kết quả tóm tắt

| # | Hạng mục | Kết quả | Mức | Trạng thái |
|---|---|---|---|---|
| S1 | Secrets / API key trong mã | Không tìm thấy. Không có `.env`. Mật khẩu/OTP demo (`≥6 ký tự`, `123456`) là giá trị mô phỏng công khai. | — | OK |
| S2 | HTML không an toàn / XSS | Không dùng `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`. Mọi nội dung (kể cả ghi chú nhập tay, câu hỏi AI) render qua JSX (tự escape). | — | OK |
| S3 | Dữ liệu sức khỏe trong localStorage | **Đã sửa.** Mock DB trước đây lưu localStorage (bền vững, mọi người dùng chung máy đọc được). Nay lưu **sessionStorage** (mất khi đóng tab); khóa cũ bị xóa khi khởi động. localStorage chỉ còn tùy chọn giao diện + id thành viên đang chọn (không có số đo). Bản nháp onboarding chỉ trong bộ nhớ. | Trung bình | Đã sửa |
| S4 | Lộ dữ liệu sau đăng xuất | **Đã sửa.** Đăng xuất trước đây không xóa cache TanStack Query và lịch sử chat AI → người dùng sau trên cùng tab có thể thấy dữ liệu cũ. Nay `qc.clear()` + xóa chat + đặt lại thành viên đang chọn. E2E kiểm chứng. | Trung bình | Đã sửa |
| S5 | Vượt quyền gia đình (permission bypass) | Chính sách tập trung, mặc định từ chối, áp dụng ở route/component/service/selector. URL trực tiếp bị chặn (ScreenGate + service guard). Chỉ là **mô phỏng** — sửa sessionStorage hoặc mã JS sẽ vượt qua được. | Cao (khi lên production) | Mô phỏng; backend phải thực thi |
| S6 | Rò rỉ chéo thành viên | Đổi thành viên/thu hồi quyền: cache bị xóa/reset, chat AI bị xóa, service chặn. Đã có test chuyển nhanh thành viên, thu hồi khi đang xem. RecordDetail trước đây tải hồ sơ của **mọi** thành viên rồi lọc ở UI → đã sửa thành `record.get(id)` có kiểm tra quyền. | Cao | Đã sửa (mức frontend) |
| S7 | AI trả lời về người thân không có quyền | Guardrail mô phỏng từ chối khi thiếu `vitals`+`insights`. Lỗi regex ranh giới từ tiếng Việt (mất `\p` trong template literal) khiến nhận diện sai → đã sửa + test hồi quy. | Trung bình | Đã sửa |
| S8 | Route access khi chưa đăng nhập | Loader chặn mọi route trừ `/welcome`, `/login`, `/register*`, `/dev/*` (dev chỉ có trong bản DEV). | — | OK (mô phỏng) |
| S9 | Xử lý tệp tải lên | Không đọc/tải tệp thật; chỉ lưu tên tài liệu. Khi tích hợp thật cần kiểm tra MIME/kích thước/quét mã độc ở backend. | — | Ngoài phạm vi |
| S10 | Liên kết ngoài | Không có `target="_blank"` hay URL ngoài trong UI; chỉ `tel:`. Font tự host (`@fontsource`, `material-symbols`), không gọi CDN lúc chạy. | — | OK |
| S11 | Dữ liệu nhạy cảm trong URL | Không đưa dữ liệu sức khỏe vào query string; chỉ id tài nguyên và tham số giao diện (`?type=weight`, `?member=father`). | — | OK |
| S12 | Lỗ hổng phụ thuộc | `npm audit`: **0 vulnerabilities** (03/12/2026). Không chạy `npm audit fix --force`. | — | OK |
| S13 | Đọc to dữ liệu nhạy cảm | Không tự đọc; chỉ đọc khi người dùng bấm; dừng khi đổi màn hình. | Thấp | OK |
| S14 | CSP / header bảo mật | Chưa cấu hình (phụ thuộc máy chủ triển khai). Khuyến nghị CSP `default-src 'self'`, `frame-ancestors 'none'`, HSTS. | Thấp | Khuyến nghị |

## Giới hạn
- Không có pentest, không có phân tích động trên môi trường thật, không có backend để kiểm tra xác thực/phân quyền thật.
- Kiểm soát quyền ở frontend chỉ giúp giao diện hành xử đúng; **không được coi là biện pháp bảo mật**.
