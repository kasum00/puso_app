# Runbook — triển khai, migration, rollback (Phase 31; chưa áp dụng cho môi trường thật)

Chính sách gốc: `MIGRATION_POLICY.md` (chỉ tiến, không sửa migration đã commit — `db:immutable`; không `migrate dev`/`reset` ngoài máy cục bộ).

## Trước khi phát hành (mọi môi trường)
1. Cổng chất lượng xanh trên commit cần phát hành (`RELEASE_READINESS.md` §A) — **CI từ xa chưa từng chạy** (chưa push, H-1).
2. `npm run ops:validate-env -- <tệp biến môi trường đích> --target staging|production` phải sạch.
3. Sao lưu + `ops:verify` đạt (staging/production: PITR + diễn tập thật — chưa có).
4. Quét: `npm audit --omit=dev`, Gitleaks, Trivy (bản vá = 0). CVE hệ điều hành chưa vá còn mở là **chặn production** (không triệt tiêu).

## Thứ tự
`migrate job` (image `puso-backend-migrate`, vai trò DDL) → kiểm `db:status`/`db:drift` → rollout `worker` → rollout `api` (api trước/sau worker đều an toàn nếu migration tương thích hai chiều: mẫu expand → deploy → contract ở hai phát hành khác nhau).

## Rollback
- **Mã (không đổi lược đồ):** triển khai lại image trước (`:<tag cũ>`); không cần khôi phục dữ liệu.
- **Có migration:** migration chỉ tiến ⇒ rollback = triển khai image cũ **vẫn chạy được trên lược đồ mới** (đảm bảo bằng expand/contract); nếu không khả thi: khôi phục từ sao lưu trước migration vào DB mới (`local-operations.md` §6) — mất dữ liệu ghi sau thời điểm sao lưu (RPO), phải được chấp nhận trước.
- **Tuyệt đối không** sửa `_prisma_migrations` bằng tay hay chỉnh migration đã áp dụng.

## Điều chưa có
IaC, secret manager/KMS, hosting (BD-15), pipeline deploy tự động, canary, đồng hồ RTO đo thật. Ghi ở `RELEASE_READINESS.md` §C.
