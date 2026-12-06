# MIGRATION POLICY — forward-only + backup/restore (Phase 19.1, audit M-3)

Thay cho yêu cầu cũ "migration tiến/lùi được test" của DoD chung (BACKEND_IMPLEMENTATION_PLAN). Quyết định: **BD-31**.

## 1. Quy tắc
1. **Chỉ tiến.** Không viết và không chạy migration lùi (`down.sql`). Lý do: migration lùi trên dữ liệu thật thường mất dữ liệu (DROP COLUMN, đổi CHECK) và gần như không bao giờ được diễn tập; hồi phục thật dựa vào backup.
2. **Không bao giờ sửa, đổi tên hay xóa migration đã commit.** Lỗi trong migration đã commit được sửa bằng **một migration mới**. Kiểm tra tự động: `npm run db:immutable [baseRef]` (CI so với nhánh đích của PR).
3. **Không xóa lịch sử migration** để "chữa" drift. Drift được xử lý bằng migration mới hoặc sửa `schema.prisma`.
4. **Không reset** DB dev, staging hay production nếu không có ủy quyền rõ ràng của chủ sở hữu.
5. **Tương thích ngược (expand → migrate → contract).** Mỗi migration phải chạy được khi phiên bản ứng dụng *trước* vẫn đang phục vụ. Ví dụ: thêm cột nullable trước, ghi hai nơi, rồi mới bỏ cột cũ ở release sau. Nhờ vậy rollback **ứng dụng** không cần rollback DB.
6. Migration được viết bằng SQL tay (`prisma/migrations/<timestamp>_<name>/migration.sql`). Đối tượng Prisma không mô hình được (CHECK, partial index, hàm, partition) chỉ có trong SQL; `npm run db:drift` phải sạch.
7. Thứ tự lệnh trong một migration phải đúng với **dữ liệu có sẵn**, không chỉ với DB trống. Ví dụ: bỏ CHECK cũ → chuyển đổi dữ liệu → thêm CHECK mới. Lỗi loại này đã bị test nâng cấp bắt được ngay trong Phase 19.1 (xem §5).
8. Index trên bảng lớn: `CREATE INDEX CONCURRENTLY` trong một migration riêng (không chạy được trong transaction).

## 2. Kiểm thử tự động (`test/integration/migrations.spec.ts`)
Mọi thao tác diễn ra trên DB tạm `puso_mig_*` (tạo và xóa trong test, không đụng `puso` hay `puso_test`):
- **DB trống:** `migrate deploy` toàn bộ → `migrate status` sạch → `migrate diff` với `schema.prisma` rỗng → lịch sử `_prisma_migrations` đúng thứ tự.
- **Nâng cấp từ bản trước:** áp mọi migration trừ migration mới nhất (bản phát hành trước) → chèn dữ liệu có hình dạng của bản trước (vd. tài khoản `locked`) → `migrate deploy` → kiểm tra dữ liệu đã chuyển đổi, CHECK mới hoạt động, index mới tồn tại.
- **Backup/restore:** `pg_dump -Fc` DB đã nâng cấp → `pg_restore --exit-on-error` vào một DB trống khác → so sánh dữ liệu, lịch sử migration (cả checksum), danh sách constraint, và quyền của `puso_app`.

CI chạy các test này trong `npm run test:int` (Postgres 16 service container; `postgresql-client-16` trên runner). Local: `pg_dump`/`pg_restore` chạy trong container compose để cùng major version với server.

## 3. Quy trình phát hành (dự kiến cho staging/production)
1. Backup trước migrate: `pg_dump -Fc` (hoặc snapshot/PITR của dịch vụ DB được chọn ở Phase 31) — lưu kèm commit và danh sách migration.
2. Chạy job migrate: image `--target migrate` (`node scripts/prisma-as-migrator.js migrate deploy`, role `puso_migrator`).
3. Rollout `api`/`worker` (image runtime không chứa Prisma CLI).
4. Smoke test (`/readyz`, đăng nhập thử bằng tài khoản kiểm thử).

## 4. Khôi phục
| Tình huống | Cách xử lý |
|---|---|
| Migration lỗi giữa chừng (P3018) | Postgres chạy mỗi migration trong transaction → không có thay đổi một nửa. Sửa nguyên nhân (dữ liệu hoặc migration mới), rồi `prisma migrate resolve --rolled-back <name>` và deploy lại. Không sửa file đã commit. |
| Ứng dụng mới lỗi, schema mới vẫn đúng | Rollback image ứng dụng (schema tương thích ngược theo §1.5). |
| Migration đã chạy nhưng làm hỏng dữ liệu | Migration sửa tiếp (forward fix) nếu dữ liệu suy ra được; nếu không: khôi phục từ backup §3.1 vào DB mới, kiểm tra, rồi chuyển kết nối. Dữ liệu ghi sau thời điểm backup phải được đối soát thủ công (chưa có PITR — Phase 31). |
| Khôi phục toàn bộ (thảm họa) | `createdb` → `pg_restore --exit-on-error --no-owner -d <db> <dump>` bằng role `puso_migrator` (role DB đã tạo bằng `docker/postgres/init/01-roles.sh`) → `migrate status` phải "up to date" → `/readyz`. |

**Giới hạn:** chưa có PITR, chưa có diễn tập RTO/RPO, chưa có backup mã hóa ngoài site — thuộc Phase 31 (SECURITY_ARCHITECTURE §7). Test ở §2 chứng minh dump/restore *logic* giữ nguyên dữ liệu và schema, không phải năng lực khôi phục vận hành.

## 5. Ghi chú về `20261204000100_auth_hardening`
Migration này được viết trong Phase 19.1 và **chưa từng commit hay phát hành**. Test nâng cấp phát hiện nó `UPDATE ... 'suspended'` trước khi thay CHECK, nên DB có tài khoản `locked` sẽ không nâng cấp được. Vì chưa phát hành, file được sửa tại chỗ (đổi thứ tự lệnh). Checksum đã ghi trong hai DB local (`puso`, `puso_test`) — nơi duy nhất nó từng được áp, cả hai không có dòng `locked` — được cập nhật cho khớp; schema thu được giống hệt, không reset DB nào. Từ commit Phase 19.1 trở đi, file này thuộc quy tắc §1.2.
