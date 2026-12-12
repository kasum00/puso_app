# Danh sách kiểm tra phát hành & sẵn sàng production (Phase 31, cập nhật Phase 38.1)

Ba mức tách bạch. **Chỉ mức A có bằng chứng thực tế (chạy cục bộ). B và C chưa đạt và không được tuyên bố đạt.** Ký duyệt: kỹ thuật + pháp lý + clinical owner (cho tính năng lâm sàng) — hiện **chưa có ai ký**.

## A. Sẵn sàng cục bộ (dev, dữ liệu tổng hợp) — ĐẠT theo `PHASE_31_REPORT.md`; **nghiệm thu cục bộ Phase 38: đạt** (`PHASE_38_REPORT.md`, `PHASE_38_1_REPORT.md`, `FINAL_ACCEPTANCE.md`)
- [x] Cổng chất lượng đầy đủ (backend lint/typecheck/build/unit/Prisma/db:*/integration; frontend lint/tsc/vitest/build/E2E mock + thật) — lượt cuối Phase 38.1 ở `PHASE_38_1_REPORT.md`; biên bản giải nén/cài/build/smoke của đúng commit ở `release/phase38_1-evidence/verification.json`.
- [x] Migration chỉ tiến, không lệch (`db:immutable`, `db:drift`); sao lưu → khôi phục DB + object vào nơi tạm → đối chiếu số hàng và SHA-256 (`ops:verify`).
- [x] Liveness/readiness API và worker; cảnh báo vận hành cho hàng đợi, outbox, scanner, chữ ký ClamAV, kho đối tượng, quét kẹt (`ops-status`).
- [x] Xác thực env theo mục tiêu (`ops:validate-env`), khóa refresh tách khỏi pepper, adapter dev bị từ chối ở staging/production (test chạy được).
- [x] Giới hạn tài nguyên: tệp 15 MiB, hạn mức dung lượng/chủ dữ liệu, quét ClamAV song song, backfill liều ≤ 90 ngày, giới hạn payload risk-engine.
- [x] Không xóa tự động dữ liệu chưa được phê duyệt (khóa + test). Phase 38: dữ liệu lối sống cũng không có job xóa.
- [x] Lối sống (Phase 32–38): ma trận quyền 7 tác nhân, biên nửa đêm/múi giờ, log che trường lối sống, sao lưu đối chiếu 14 bảng, E2E thật 6 trụ cột + người thân + liên kết; đo hiệu năng tổng hợp (một máy).

## B. Sẵn sàng staging — CHƯA ĐẠT (cần phụ thuộc ngoài)
- [ ] CI GitHub chạy thật xanh (workflow có, **chưa từng chạy từ xa**, chưa push).
- [ ] Hosting đã chọn (BD-15, sau đánh giá pháp lý/lưu trữ trong nước L2); IaC; secret manager/KMS cho `JWT_SIGNING_KEYS`, `OTP_PEPPER`, `LOG_HASH_PEPPER`, `REFRESH_DERIVATION_KEY`, khóa S3.
- [ ] Nhà cung cấp SMS thật (staging/production **từ chối** `SMS_PROVIDER=log`); không có nhà cung cấp ⇒ không thể đăng ký người dùng thật.
- [ ] Pager/on-call + dashboard (chưa chọn); cảnh báo hiện chỉ ở log + `/internal/ops-status`.
- [ ] Object storage S3 tương thích thật (SSE, versioning, lifecycle, sao lưu khác tài khoản) và ClamAV cập nhật chữ ký tự động có giám sát.
- [ ] Diễn tập khôi phục trên hạ tầng staging; game day có người.

## C. Sẵn sàng production — CHƯA ĐẠT (chặn)
- [ ] **Pentest bên ngoài** (chưa làm) và ASVS L2 do bên độc lập thẩm định.
- [ ] **Kiểm thử tải quy mô thật** (mọi số đo ở đây là một máy, dữ liệu tổng hợp; Phase 38 đo thêm lối sống: 630 ghi nhận, 500 nhắc/3,1 s).
- [ ] Cảnh báo vận hành riêng cho worker nhắc nhở; chính sách lưu giữ/xóa dữ liệu lối sống (`FINAL_ACCEPTANCE.md` §C).
- [ ] **CVE còn tồn tại** — Phase 38.1 đã áp mọi OS patch khả dụng và rebuild/rescan: backend/migrate mỗi image **9 HIGH/CRITICAL (6 CVE riêng)**, risk-engine **47 HIGH (11 CVE riêng)**; OS fixable = **0**. Full findings: **221/232/196**, fixable ngoài OS **0/11/6** (migrate glob/minimatch, risk pip). Không suppress, không coi image sạch. Chi tiết và dữ liệu quét đầy đủ ở `PHASE_38_1_REPORT.md`.
- [ ] PITR thật + diễn tập RTO/RPO đo được; sao lưu mã hóa, ngoài máy/tài khoản.
- [ ] Pháp lý (L1–L3): văn bản đồng thuận được duyệt (hiện version 0 = nháp), lưu giữ/xóa, thông báo vi phạm dữ liệu, lưu trữ trong nước, nhà cung cấp LLM/SMS/hosting.
- [ ] Chính sách xóa dữ liệu thật + xử lý bản sao lưu (BD-33, `RETENTION_POLICY.md` §4).
- [ ] Quy trình break-glass; xuất audit sang kho bất biến.
- [ ] **Chức năng chưa tồn tại / hoãn:** thiết bị & ingest thật (Phase 23, chờ phần cứng — BD-14/BD-50), LLM thật, mô hình nguy cơ được thẩm định (BD-12; hiện luôn `not_available`/`withheld`), tích hợp bệnh viện, thanh toán, push/SMS, điều phối cấp cứu thật, care-task/nudge (BD-11).
- [ ] Clinical owner duyệt mọi hiển thị lâm sàng (ngưỡng, baseline `HEALTH_BASELINE_MIN_DAYS`, nội dung chương trình).

## Cách dùng
Trước mỗi phát hành: chạy mục A trên đúng commit, ghi kết quả; mục B/C chỉ tick khi có bằng chứng đính kèm (đường dẫn log, ảnh chụp, biên bản). Một mục không có bằng chứng giữ nguyên chưa tick.
