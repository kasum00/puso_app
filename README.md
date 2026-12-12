# puso_app — PUSO

PUSO là ứng dụng web ưu tiên điện thoại, gồm frontend React/Vite và backend NestJS, PostgreSQL, Redis, MinIO, ClamAV. Có hai chế độ: **mock** để xem giao diện và **http** để dùng API/DB thật tại máy local.

Trạng thái: đã xác minh cục bộ ở Phase 38.1; **chưa sẵn sàng staging/production**. Xem [báo cáo xác minh](docs/backend/PHASE_38_1_REPORT.md), [nghiệm thu](docs/backend/FINAL_ACCEPTANCE.md) và [các chặn phát hành](docs/backend/RELEASE_READINESS.md). Dùng dữ liệu tổng hợp khi chạy thử; thiết bị thật, SMS/push, LLM và mô hình nguy cơ được thẩm định vẫn được hoãn.

## 1. Yêu cầu

- Node.js **22.21+ hoặc 24**, npm 10+ (đã kiểm chứng với Node 24 trên Windows; image backend dùng Node 22).
- Docker Desktop đang chạy Linux containers; kiểm tra bằng `docker info`.
- Git; các lệnh bên dưới dùng **PowerShell**.

```powershell
git clone https://github.com/kasum00/puso_app.git
cd puso_app
npm ci
```

## 2. Xem nhanh giao diện với dữ liệu mock

Chạy ở thư mục gốc:

```powershell
$env:VITE_API_MODE='mock'
npm run dev -- --port 5173 --strictPort
```

Mở **http://localhost:5173**. Chế độ mock dùng số điện thoại bất kỳ, mật khẩu tối thiểu 6 ký tự và OTP `123456`; dữ liệu demo lưu trong sessionStorage. Chế độ này không cần backend/Docker. Dừng bằng **Ctrl+C**.

## 3. Cài backend thật — chỉ làm lần đầu

Từ thư mục gốc:

```powershell
# Giữ nguyên .env nếu máy này đã được cấu hình trước đó.
if (-not (Test-Path backend/.env)) {
    Copy-Item backend/.env.example backend/.env
}
cd backend
npm ci
npx prisma generate
```

Mở `backend/.env`, thay toàn bộ giá trị `change-me-*` và điền các khóa còn trống. Giữ `NODE_ENV=development`, `SMS_PROVIDER=log`, `APP_ORIGIN=http://localhost:5173` cho cấu hình local này.

| Biến trong `.env` | Cách điền |
|---|---|
| `POSTGRES_PASSWORD` | Mật khẩu riêng cho tài khoản quản trị DB |
| `PUSO_MIGRATOR_PASSWORD` | Mật khẩu riêng; điền đúng mật khẩu này vào `MIGRATION_DATABASE_URL` |
| `PUSO_APP_PASSWORD` | Mật khẩu riêng; điền đúng mật khẩu này vào `DATABASE_URL` |
| `MINIO_ROOT_USER` / `S3_ACCESS_KEY_ID` | Cùng một tên tài khoản MinIO local |
| `MINIO_ROOT_PASSWORD` / `S3_SECRET_ACCESS_KEY` | Cùng một mật khẩu MinIO local |
| `JWT_SIGNING_KEYS` | JSON một dòng do lệnh sinh khóa bên dưới tạo |
| `OTP_PEPPER`, `LOG_HASH_PEPPER` | Hai chuỗi ngẫu nhiên khác nhau, mỗi chuỗi ít nhất 32 ký tự |

Sinh khóa JWT và chuỗi ngẫu nhiên, chạy tại `backend/`, rồi dán kết quả vào đúng biến trong `.env`:

```powershell
node scripts/generate-jwt-key.js
# Chạy lệnh này riêng cho từng mật khẩu/pepper; hex dùng được trực tiếp trong URL DB.
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Hai URL DB giữ đúng tài khoản/cổng/tên DB như `.env.example`: `puso_app` và `puso_migrator`, host `127.0.0.1`, cổng `55432`, DB `puso`. Không commit `.env` hoặc khóa riêng. Nếu đã có volume PostgreSQL, giữ cấu hình cũ: sửa mật khẩu trong `.env` không tự đổi mật khẩu trong DB hiện có.

Kiểm cấu hình, bật các dịch vụ và áp migration:

```powershell
# Vẫn ở backend/
npm run ops:validate-env -- .env --target development
docker compose --profile files up -d postgres redis minio clamav
docker compose ps
npm run db:migrate
npm run db:status
npm run build
```

ClamAV cần thời gian nạp chữ ký ở lần khởi động đầu. DB/Redis/MinIO/ClamAV chỉ mở cổng trên loopback; frontend proxy `/api` đến backend.

## 4. Chạy app với API/DB thật

Mở **ba terminal riêng**. Mỗi terminal bắt đầu tại thư mục gốc `puso_app`.

**Terminal 1 — API:**

```powershell
cd backend
npm start
```

**Terminal 2 — worker (bắt buộc cho OTP, quét tệp, thông báo và nhắc nhở):**

```powershell
cd backend
npm run start:worker
```

**Terminal 3 — frontend:**

```powershell
$env:VITE_API_MODE='http'
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Mở **http://localhost:5173** để đăng ký/đăng nhập. Ở chế độ HTTP, OTP được tạo riêng cho mỗi yêu cầu và hiện ở **terminal worker** với cấu hình development; OTP mock `123456` không áp dụng. Adapter local không gửi SMS thật.

Kiểm tra trạng thái:

```powershell
curl.exe http://localhost:3000/healthz
curl.exe http://localhost:3000/readyz
curl.exe http://127.0.0.1:3001/healthz
```

Mỗi lần bật lại máy: bật Docker Desktop, chạy `docker compose --profile files up -d postgres redis minio clamav` tại `backend/`, rồi mở ba tiến trình trên. Sau khi cập nhật mã, chạy lại `npm ci` ở root/backend nếu lockfile đổi, `npx prisma generate`, `npm run db:migrate` và `npm run build` tại backend trước khi dùng `npm start`.

## 5. Truy cập từ điện thoại cùng Wi-Fi

Lấy IPv4 của máy tính bằng `ipconfig`, mở `http://<IPv4>:5173` trên điện thoại để xem giao diện. Nếu firewall chặn, cho phép Node trên mạng Private.

Để dùng phiên đăng nhập đầy đủ trên LAN, cần **HTTPS với chứng chỉ được điện thoại tin cậy** vì cookie refresh có thuộc tính Secure. Làm theo [runbook §10: HTTPS LAN](docs/backend/runbooks/local-operations.md#10-lệnh-chạy-bản-đã-build-và-truy-cập-lan-phase-381), gồm sinh CA/cert dev và đặt `APP_ORIGIN` theo URL HTTPS. IP mẫu trong runbook phải thay bằng IP hiện tại. Chưa kiểm chứng trên điện thoại thật; upload/download tệp qua LAN cần cấu hình endpoint MinIO HTTPS riêng.

## 6. Dừng app

Nhấn **Ctrl+C** tại cả ba terminal, rồi tại `backend/`:

```powershell
docker compose --profile files --profile app stop
```

Lệnh này giữ dữ liệu trong volume. Không thêm `-v` vào `docker compose down` trừ khi chủ ý xóa dữ liệu.

## 7. Kiểm tra chất lượng và xử lý lỗi

Frontend, từ thư mục gốc:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Backend, tại `backend/`, khi dịch vụ Docker đã chạy:

```powershell
npx prisma validate
npm run db:immutable
npm run db:drift
npm run db:status
npm run typecheck
npm run lint
npm test
npm run build
npm run test:int:fresh
```

E2E thật: chạy `npm run test:e2e:real` từ root sau khi backend đã build. **Chạy integration và E2E thật tuần tự**; `test:int:fresh` tạo lại DB `puso_test` và reset riêng Redis test DB 15. E2E thật dùng Redis DB 14 và tự bật/tắt API/worker/frontend riêng. Playwright dùng Chrome/Edge hệ thống nếu có; có thể đặt `PW_CHROME` hoặc cài Chromium bằng `npx playwright install chromium`.

| Lỗi thường gặp | Cách kiểm tra |
|---|---|
| Không kết nối DB/Redis | `docker info`, `docker compose ps` tại backend; kiểm cổng 55432/6379 |
| OTP không hiện | Worker phải chạy; kiểm `NODE_ENV=development`, `SMS_PROVIDER=log` |
| Tệp chưa quét xong | Kiểm worker, MinIO và trạng thái ClamAV |
| Đổi `.env` nhưng app vẫn dùng giá trị cũ | Dừng và chạy lại API/worker; kiểm biến môi trường đã đặt trong terminal |
| Cổng 5173/3000 đã được dùng | Dừng đúng tiến trình PUSO cũ trước khi khởi động |

Vận hành, sao lưu/khôi phục và xử lý sự cố: [runbook local](docs/backend/runbooks/local-operations.md). Thiết kế API: [OpenAPI](docs/backend/openapi.yaml). Trạng thái các phase: [PHASE_REGISTRY](docs/backend/PHASE_REGISTRY.md). Các chặn bảo mật, hạ tầng, pháp lý và nội dung vẫn theo [RELEASE_READINESS](docs/backend/RELEASE_READINESS.md).
