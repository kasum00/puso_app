import { apiMode } from '@/services'
import * as Seed from '@/constants/seed'
import { db, patchDb } from '@/services/mocks/db'

// Bản demo cho Ban giám khảo (VITE_DEMO=1, chỉ chế độ mock): vào thẳng tài khoản mẫu, không cần đăng nhập.
// Phải chạy TRƯỚC khi tạo router: router chạy loader (kiểm tra phiên) ngay lúc khởi tạo.
if (apiMode === 'mock' && import.meta.env.VITE_DEMO === '1' && !db().sessionUserId) patchDb({ sessionUserId: Seed.USER.id })
