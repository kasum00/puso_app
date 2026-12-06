# Runbook — xoay khóa ký JWT (Phase 19.1, audit M-9)

**Áp dụng cho:** `JWT_SIGNING_KEYS` (Ed25519 JWK set). Access token ký bằng EdDSA qua thư viện `jose` (`src/common/auth/jwt.ts`); header mang `kid`. Khóa **đầu tiên** trong tập dùng để ký, mọi khóa trong tập dùng để xác minh.

**Không bao giờ** commit khóa thật, dán khóa vào issue/chat/log, hay đưa khóa vào image. Khóa chỉ nằm trong secret store của môi trường (chọn ở Phase 31); local dùng `.env` (đã nằm trong `.gitignore`).

## 1. Xoay định kỳ (không khẩn cấp)
Tần suất đề xuất: 90 ngày, hoặc khi có thay đổi nhân sự có quyền đọc secret.

1. Lấy giá trị hiện tại từ secret store (`<old>` = chuỗi JSON `{"keys":[...]}`).
2. Sinh khóa mới đặt trước khóa cũ — chạy trên máy tin cậy, không lưu ra file:
   ```powershell
   node scripts/generate-jwt-key.js '<old>'
   ```
   Kết quả: `{"keys":[<mới>, <cũ>...]}`.
3. Ghi kết quả vào secret store, rollout lại **mọi** tiến trình `api` (worker không ký JWT). Trong lúc rollout, instance cũ vẫn ký bằng khóa cũ — instance mới xác minh được vì khóa cũ vẫn còn trong tập; instance cũ không xác minh được token ký bằng khóa mới ⇒ **bước 3a**:
   - 3a (khuyến nghị, rollout nhiều instance): làm hai lượt. Lượt 1 thêm khóa mới vào **cuối** tập (`{"keys":[<cũ>, <mới>]}`), rollout hết. Lượt 2 đưa khóa mới lên đầu, rollout. Khi đó không instance nào nhận token mà nó không xác minh được.
4. Chờ ít nhất `ACCESS_TOKEN_TTL_SECONDS` (mặc định 900 s) + độ lệch đồng hồ (60 s) sau khi instance cuối cùng chuyển sang ký bằng khóa mới.
5. Xóa khóa cũ khỏi tập, rollout. Refresh token **không** phụ thuộc khóa JWT (là chuỗi ngẫu nhiên, lưu băm trong DB), nên người dùng không bị đăng xuất.
6. Kiểm tra: `GET /api/v1/me` với token mới → 200; log không có tăng đột biến `UNAUTHENTICATED`.

## 2. Xoay khẩn cấp (nghi lộ khóa)
1. Sinh tập **chỉ chứa khóa mới**: `node scripts/generate-jwt-key.js` (không truyền khóa cũ).
2. Cập nhật secret, rollout ngay mọi `api`. Mọi access token cũ bị từ chối (`kid` không còn trong tập ⇒ 401); client tự refresh bằng refresh token và nhận access token mới.
3. Nếu nghi kẻ tấn công đã dùng khóa để giả mạo token cho tài khoản cụ thể: thu hồi phiên các tài khoản đó qua `AccountAccessService.revokeAllSessions(userId, 'admin')` (chưa có endpoint quản trị — gọi qua script vận hành có kiểm soát; endpoint admin thuộc phase sau).
4. Ghi sự cố (thời điểm, phạm vi, khóa nào) vào nhật ký sự cố.

Lưu ý: kẻ có khóa ký chỉ tạo được **access token**; không tạo được refresh token, và guard vẫn kiểm tra trạng thái phiên (`SessionState`) cùng `users.status` — token giả mạo cho phiên đã thu hồi hoặc tài khoản bị tạm ngưng vẫn bị từ chối. Token giả mạo cho phiên còn hiệu lực thì được chấp nhận tới khi khóa bị loại.

## 3. Kiểm chứng tự động
`test/unit/auth.spec.ts` có test cho: xác minh bằng khóa cũ sau khi thêm khóa mới (xoay), từ chối `kid` lạ, từ chối HS256/`alg` khác, từ chối `typ` sai, `iat` ở tương lai.

## 4. Giới hạn
- Chưa có secret store/KMS (Phase 31); khóa riêng nằm trong biến môi trường của tiến trình.
- Chưa có JWKS công khai — không cần vì chỉ backend tự xác minh.
