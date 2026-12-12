# Phase 38.1 — Final Release Verification (cục bộ)

Tiếp từ `bffcd74`, ngày 2026-12-12 (Asia/Saigon). Phạm vi: xác minh cuối, dữ liệu tổng hợp; không tính năng mới, không push/deploy/Phase 39. Giữ mọi hoãn và chặn ở `FINAL_ACCEPTANCE.md` và `RELEASE_READINESS.md`.

## Thay đổi và điều tra
- Giữ base tags `node:22.21-bookworm-slim`, `python:3.12-slim`; rebuild không cache để áp OS updates. Backend thêm upgrade ở tầng deps; sửa literal `\n` thành nối dòng Dockerfile. Risk upgrade dùng `--no-install-recommends`. Không đổi manifest/lock dependency ứng dụng/migration.
- Gate đầu: 9 timeout SOS, dừng lượt đã thất bại để điều tra. DB mới khởi động lại ID outbox, Redis giữ completed job `outbox-<id>` nên BullMQ bỏ payload mới trùng ID. Tái hiện độc lập xác nhận payload cũ được giữ. `test:int:fresh` nay reset **chỉ Redis DB 15**, có guard; test quyền thay `FLUSHALL` bằng `FLUSHDB`. Không đổi assertion. SOS sau sửa **31/31**. Một lần chạy ngay sau khi dừng Jest bị chặn bởi kết nối DB chưa đóng; xác nhận không còn kết nối rồi mới chạy tiếp.
- Script đóng gói cũ không nằm trong cây Git/gói Phase 38. `scripts/package-local-release.py` giữ định dạng ZIP phẳng + `SHA256SUMS`, lấy bytes từ `git archive`, thêm `SOURCE_COMMIT`, timestamp cố định theo commit và SHA-256 ZIP.

## Bảo mật
Trivy **0.77.0**, DB updated **2026-12-12 13:08:19 UTC**, mirror `public.ecr.aws/aquasecurity/trivy-db:2`. Quét `--scanners vuln`, mọi severity, cả unfixed; không ignore/suppress. Một finding là một cặp package/CVE (có thể trùng CVE giữa package/image).

| Image | Trước: full / fixable / CVE riêng | Sau: full / fixable / CVE riêng | Sau HIGH+CRITICAL / fixable / CVE riêng |
|---|---|---|---|
| backend | 261 / 40 / 131 | **221 / 0 / 123** | **9 / 0 / 6** (8 HIGH, 1 CRITICAL) |
| migrate | 272 / 51 / 136 | **232 / 11 / 128** | **9 / 0 / 6** (8 HIGH, 1 CRITICAL) |
| risk-engine | 212 / 22 / 105 | **196 / 6 / 97** | **47 / 0 / 11** (47 HIGH) |

Sau vá: **0 OS finding có bản vá khả dụng** trên cả ba image. Backend/migrate: glibc `2.36-9+deb12u15`, util-linux `2.38.1-5+deb12u4`; risk: glibc `2.41-12+deb13u6`; apt cũng cập nhật các gói OS khác (log build). Tổng hợp sau vá: **649 findings, 17 fixable ngoài OS, 155 CVE riêng**, HIGH/CRITICAL **13 CVE riêng**. Image **không sạch CVE**; production vẫn bị chặn.

Fixable còn lại ngoài OS: migrate **11 MEDIUM** (glob/minimatch trong dependency công cụ; migrate kế thừa cả devDependencies), risk **5 MEDIUM + 1 LOW** (pip 25.0.1). Không coi những mục này là đã vá. Danh sách package/version/CVE/fixed-version đầy đủ: `release/phase38_1-evidence/findings.csv`, `after-*.json`; trước vá: `before-*.json`.

Native Argon2: hash/verify/reject đạt; Prisma client/CLI **6.19.3**, OpenSSL 3 engine chạy; image migrate áp **21 migration** trên DB riêng rỗng, deploy lần hai không có pending, status/validate đạt. Risk HTTP: health 200, thiếu token 401, skeleton `withheld_low_confidence`, field thừa 422, từ chối production. Runtime không có Prisma CLI/Jest/TypeScript/effect/deepmerge-ts.

Audit đầy đủ: frontend **0**, backend **20 moderate** (dev tools); `npm audit --omit=dev` xem kết quả gate. Không nâng major dependency trong phase này. Trong fixture gate, ops-status ghi nhận warning `outbox_stalled`/`signature_stale` (chữ ký ClamAV 2026-12-09); không tuyên bố vận hành không còn cảnh báo.

## Gate sau mọi sửa
| Bộ | Kết quả thực |
|---|---|
| Backend typecheck/lint/build/openapi:sync | đạt |
| Prisma validate; db:immutable (so bffcd74); db:drift; db:status | đạt; 21 migration bất biến, không drift, không pending |
| Backend unit | **243/243, 11 suite** |
| Integration `test:int:fresh` | **657/657, 41 suite**, `--runInBand`, DB mới + Redis test mới; 428 s, không skip |
| Frontend typecheck/lint/build/vitest | đạt; **185/185, 10 tệp** |
| E2E mock / thật | **11/11 / 23/23**, retries=0 |
| npm audit --omit=dev | **0 frontend, 0 backend** |

Log đầy đủ ở `release/phase38_1-evidence/`; lượt thất bại đầu được giữ riêng (`be_int-first-failed.log`), không ghép kết quả từng phần để tuyên bố gate đạt.

## Artifact và kiểm chứng sau commit
Gói được tạo **sau commit cuối** bằng `python scripts/package-local-release.py HEAD`. Commit chính xác nằm trong `SOURCE_COMMIT`; ZIP chứa bytes của đúng committed tree, không `.env`, private key, node_modules, Git hay log test. Tên gói: `release/puso-local-release-phase38_1-<commit7>.zip`; SHA-256 ngoài gói: `<zip>.sha256`; hash từng tệp: `SHA256SUMS`.

Biên bản sau commit (không tự tham chiếu hash): **`release/phase38_1-evidence/verification.json`** ghi commit đầy đủ, đường dẫn ZIP/thư mục giải nén riêng, ZIP SHA-256, SHA-256 của manifest, số hash đã đối chiếu, command/exit/thời gian của từng bước. Chỉ biên bản có mọi exit=0 mới chứng minh kiểm chứng gói đạt; gate repo không thay thế kiểm chứng này. Log `pkg-*.log` đi cùng biên bản: Gitleaks toàn bộ cây giải nén **trước khi thêm env/cài dependency**, npm ci frontend/backend, Prisma generate/validate, migrate/status/drift, hai build, actual API/worker image smoke và 3 E2E smoke có sẵn từ gói (BD-80 refresh, pipeline tệp/ClamAV, hành trình Phase 38 frontend→API→worker) (DB mới `puso_test_package381_extract`, Redis 14, bucket riêng). Không dùng DB dev cho smoke.

Lệnh khởi động/tắt/LAN HTTP và HTTPS: `runbooks/local-operations.md` §10. IP quan sát: **192.168.1.69**; không mở DB/Redis ra LAN, không bỏ cookie Secure. Chưa kiểm bằng điện thoại thật hoặc trình đọc màn hình thật. Không có remote CI. Staging/production chưa đạt; các chặn pháp lý, clinical, Phase 23/L4, tải thật, pentest, hạ tầng, retention và các deferral cũ giữ nguyên.
