# Runbook — vận hành cục bộ: khởi động, tắt, sao lưu, khôi phục (Phase 31)

**Phạm vi:** môi trường **local** (Docker Compose, dữ liệu tổng hợp). Đây **không** phải quy trình staging/production (chưa có hosting, BD-15). Mọi lệnh chạy từ `backend/` (PowerShell hoặc bash).

## 1. Khởi động
```powershell
docker info                                   # Docker Desktop phải chạy trước
docker compose --profile files up -d postgres redis minio clamav   # ClamAV nạp chữ ký: vài phút
npm ci; npx prisma generate
npm run ops:validate-env -- .env --target development              # kiểm biến môi trường (chỉ in TÊN biến)
npm run db:migrate                            # vai trò puso_migrator
npm run start:dev                             # API :3000  (GET /healthz, /readyz)
npm run start:dev:worker                      # worker; GET 127.0.0.1:3001/healthz, /internal/queue-stats, /internal/ops-status
```
Frontend: `npm run dev` ở thư mục gốc (mock) hoặc `VITE_API_MODE=http` (xem `README.md`).

## 2. Kiểm tra sức khỏe
| Việc | Lệnh | Mong đợi |
|---|---|---|
| API sống / sẵn sàng | `curl http://localhost:3000/healthz` · `/readyz` | 200; `/readyz` 503 nếu DB hoặc Redis hỏng |
| Worker sống | `curl http://127.0.0.1:3001/healthz` | 200 khi vòng lặp có nhịp tim ≤ 60 s |
| Cảnh báo vận hành | `curl http://127.0.0.1:3001/internal/ops-status` | `{ok:true, alerts:[]}`; mã cảnh báo ở `incident-response.md` |

## 3. Tắt
```powershell
# dừng api/worker bằng Ctrl+C (SIGTERM: đóng worker BullMQ, relay outbox, Prisma, Redis — có test shutdown.spec)
docker compose --profile files stop        # giữ dữ liệu (volume)
docker compose --profile files down        # xóa container, GIỮ volume;  thêm -v sẽ XÓA DỮ LIỆU — chỉ khi chủ ý
```

## 4. Sao lưu (PostgreSQL + object storage cùng nhau)
Để cặp bản sao nhất quán: dừng `api` và `worker` trước (bản sao object là sao chép tệp mức volume, chỉ nhất quán khi lúc tĩnh).
```powershell
npm run ops:backup -- ../backups       # thư mục ../backups/ đã nằm trong .gitignore
```
Tạo `puso-backup-<thời điểm>/` gồm `db.dump` (pg_dump -Fc), `objects.tgz` (volume MinIO) và `manifest.json` (SHA-256 của hai tệp, số hàng theo bảng, danh sách tệp `clean` kèm SHA-256, số hàng `clean` mà object không còn trong kho = dấu hiệu lệch DB↔bucket). Manifest **không** chứa dữ liệu sức khỏe.
Biến: `MIGRATION_DATABASE_URL` (đọc từ `.env`; muốn sao lưu DB khác thì đặt biến này), `COMPOSE_PROJECT_NAME` (mặc định `puso`).

## 5. Kiểm chứng khôi phục (diễn tập — không đụng dữ liệu đang chạy)
```powershell
npm run ops:verify -- ../backups/puso-backup-<…>
```
Kiểm checksum → khôi phục vào **DB tạm** `puso_verify_*` và **MinIO tạm** (volume + container tạm, cổng 127.0.0.1:19000) → so số hàng 9 bảng → đọc lại và băm SHA-256 từng tệp `clean` → xóa mọi thứ tạm. Thoát mã 1 nếu có sai lệch. Bản sao bị sửa 1 byte bị từ chối ở bước checksum.

## 6. Khôi phục thật (thủ công, có chủ ý)
```powershell
npm run ops:restore -- ../backups/puso-backup-<…> puso_restored     # chỉ vào DB MỚI; từ chối tên đã tồn tại, không bao giờ ghi đè
```
Để thay DB đang chạy: dừng api/worker, đổi tên DB cũ (không xóa), khôi phục vào tên mới, trỏ `DATABASE_URL` sang đó, chạy `db:status` rồi `db:drift`, khởi động và kiểm `/readyz`. Object storage: dừng MinIO, giải nén `objects.tgz` vào volume mới (`docker run --rm -v <vol>:/data -v <dir>:/in:ro node:22.21-bookworm-slim tar xzf /in/objects.tgz -C /data`), gắn volume đó cho MinIO.

## 7. DB kiểm thử
`npm run test:int` chạy trên `puso_test` tích lũy dữ liệu qua nhiều lần chạy. `npm run test:int:fresh [-- <mẫu>]` tạo lại `puso_test` rỗng mỗi lần; `global-setup` luôn xóa DB mồ côi `puso_mig_*`/`puso_verify_*` do lần chạy bị ngắt. **Không chạy hai `test:int` cùng lúc** (dùng chung DB và Redis → lỗi giả).

## 8. Giới hạn trung thực
Chưa có PITR, chưa có sao lưu ngoài máy/khác tài khoản, chưa có mã hóa bản sao, chưa diễn tập trên hạ tầng thật (xem `RELEASE_READINESS.md`). RPO/RTO chỉ là **mục tiêu** (SECURITY_ARCHITECTURE §8), chưa được chứng minh. Diễn tập local: sao lưu ≈ 8 s, kiểm chứng ≈ 30 s trên DB kiểm thử 34,9 MB — không ngoại suy.

## 9. Cài đặt từ gói phát hành, khởi động, tắt, xử lý sự cố (Phase 38)
**Cài đặt (máy mới):** Node 22, Docker Desktop, PowerShell. Giải nén gói `puso-local-release-*.zip`, kiểm `SHA256SUMS` (`Get-FileHash -Algorithm SHA256 <tệp>` so với dòng tương ứng). Sao `backend/.env.example` → `backend/.env` và điền **giá trị tự tạo cho môi trường dev** (gói **không** chứa bí mật). Ở thư mục gốc: `npm ci`; ở `backend/`: `npm ci; npx prisma generate`. Sau đó làm §1.
**Khởi động đầy đủ:** §1 (Docker → `postgres redis minio clamav` → migrate → `start:dev` + `start:dev:worker`), rồi frontend `VITE_API_MODE=http npm run dev` ở thư mục gốc. Worker **bắt buộc** nếu muốn nhắc nhở lối sống, quét tệp và thông báo chạy.
**Tắt:** Ctrl+C api/worker/frontend (SIGTERM đóng hàng đợi sạch), rồi `docker compose --profile files down` (**không** dùng `-v`: sẽ xóa volume DB).
**Xử lý sự cố**
| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `Can't reach database server at 127.0.0.1:55432` | Docker Desktop đã tắt/khởi động lại, container `Exited (255)` | Bật Docker Desktop; `docker start puso-postgres-1 puso-redis-1 puso-minio-1 puso-clamav-1`; chờ `healthy` (ClamAV vài phút) |
| `global-setup`: `permission denied to terminate process` | Kết nối cũ còn giữ DB `puso_test` | Xác định và dừng đúng Jest/API đang giữ `puso_test`, chờ kết nối đóng rồi mới chạy `npm run test:int:fresh`; không tăng quyền migrator |
| Test/E2E chạy cùng lúc lỗi lung tung | Hai tiến trình dùng chung DB | Chỉ chạy **một** bộ test mỗi lần |
| E2E thật: `Timed out waiting 60000ms from config.webServer` | Backend chưa build hoặc dịch vụ chưa lên | `npm run build` ở `backend/`, kiểm §2, chạy lại |
| 401 hàng loạt khi test dời đồng hồ | Token hết hạn (TTL tối đa 3600 s) | Giữ thay đổi đồng hồ trong một giờ (xem `phase38.spec.ts`) |
| 429 khi đăng ký nhiều người dùng test | Giới hạn OTP/IP | `resetRedis` trong test, hoặc đợi hết cửa sổ |
| Nhắc nhở lối sống không đến | Worker không chạy, thiếu đồng ý `lifestyle_self_report`, hộp thông báo đã tắt, hoặc đã trễ >3 giờ (bị bỏ qua) | Bật worker; kiểm đồng ý; xem `/internal/ops-status` |
| Ảnh `docs/visual` bị đổi sau E2E | E2E ghi ảnh | `git checkout docs/visual` |
| Biểu tượng trống | Dùng biểu tượng mới chưa nằm trong bộ con | `npm run icons:subset` |

## 10. Lệnh chạy bản đã build và truy cập LAN (Phase 38.1)
Từ thư mục giải nén, sau khi tạo `backend/.env` bằng bí mật dev riêng và cài/build theo §9. Mở ba terminal PowerShell:

```powershell
# Terminal 1: backend + dịch vụ; giữ cổng dữ liệu chỉ ở loopback
cd backend
docker compose --profile files up -d postgres redis minio clamav
npm run ops:validate-env -- .env --target development
npm run db:migrate
npm start
```
```powershell
# Terminal 2: thư mục gốc bản giải nén
cd backend
npm run start:worker
```
```powershell
# Terminal 3: thư mục gốc; máy tính mở http://localhost:5173
$env:VITE_API_MODE='http'
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```
Điện thoại cùng Wi-Fi: mở `http://192.168.1.69:5173` (IP quan sát lúc kiểm chứng; xem IP hiện tại bằng `ipconfig`). Chỉ frontend nhận kết nối LAN, `/api` proxy tới API loopback. Nếu Windows chặn, cho phép Node trên mạng **Private**; không mở cổng DB/Redis/MinIO ra LAN. HTTP trên địa chỉ LAN không giữ được cookie `__Host-puso_rt; Secure`: để dùng phiên đăng nhập đầy đủ cần HTTPS được điện thoại tin cậy, không bỏ thuộc tính Secure.

**HTTPS LAN cho dev** (cần OpenSSL, IP máy hiện tại; chỉ dùng dữ liệu tổng hợp). Từ thư mục gốc, tạo CA/cert ngoài Git:

```powershell
$lan='192.168.1.69' # thay nếu ipconfig cho IP khác
New-Item -ItemType Directory -Force .scratch_lan | Out-Null
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -keyout .scratch_lan/ca.key -out .scratch_lan/ca.crt -subj '/CN=PUSO Local Dev CA' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign'
openssl req -newkey rsa:2048 -nodes -keyout .scratch_lan/server.key -out .scratch_lan/server.csr -subj "/CN=$lan"
"subjectAltName=IP:$lan,DNS:localhost`nextendedKeyUsage=serverAuth`nkeyUsage=digitalSignature,keyEncipherment`nbasicConstraints=CA:FALSE" | Set-Content -Encoding ascii .scratch_lan/server.ext
openssl x509 -req -in .scratch_lan/server.csr -CA .scratch_lan/ca.crt -CAkey .scratch_lan/ca.key -CAcreateserial -days 7 -out .scratch_lan/server.crt -extfile .scratch_lan/server.ext
```
Cài **chỉ `ca.crt`** và bật tin cậy CA trên điện thoại theo hệ điều hành (không chuyển `.key`). Dừng API/frontend bằng Ctrl+C; chạy lại API ở terminal 1 với `$env:APP_ORIGIN='https://192.168.1.69:5173'; npm start`. Terminal 3 từ thư mục gốc:

```powershell
$env:VITE_API_MODE='http'
node --input-type=module -e "import {createServer} from 'vite'; import fs from 'node:fs'; const s=await createServer({server:{host:'0.0.0.0',port:5173,strictPort:true,https:{key:fs.readFileSync('.scratch_lan/server.key'),cert:fs.readFileSync('.scratch_lan/server.crt')}}}); await s.listen(); s.printUrls()"
```
Mở `https://192.168.1.69:5173`. Chưa kiểm trên điện thoại thật, chưa chứng minh upload/download tệp trên LAN (URL MinIO local cần cấu hình HTTPS riêng); không coi các lệnh này là bằng chứng thiết bị thật.

**Tắt**: Ctrl+C ở cả ba terminal, rồi từ `backend/`: `docker compose --profile files --profile app stop`. Giữ nguyên volume; không thêm `-v`. Gói không kèm `.env`, CA hay private key. Khóa/CA dev hết hạn sau 7 ngày; không dùng cho staging/production.
