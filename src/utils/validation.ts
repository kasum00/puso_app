import { z } from 'zod'
const phone = z.string().trim().regex(/^(0|\+84)[\s]?\d{3}[\s]?\d{3}[\s]?\d{3,4}$/, 'Số điện thoại chưa đúng. Ví dụ: 0903 842 119')
/** Server rule (SECURITY §1.1, C12): ≥ 8 characters. The frozen mock keeps its original 6. */
const PW_MIN = import.meta.env.VITE_API_MODE === 'http' ? 8 : 6
export const loginSchema = z.object({ phone: z.string().trim().min(1, 'Vui lòng nhập số điện thoại hoặc email'), password: z.string().min(PW_MIN, `Mật khẩu cần ít nhất ${PW_MIN} ký tự`) })
export const registerSchema = z.object({ fullName: z.string().trim().min(2, 'Vui lòng nhập họ và tên'), phone, email: z.string().trim().email('Email chưa đúng định dạng').or(z.literal('')), password: z.string().min(PW_MIN, `Mật khẩu cần ít nhất ${PW_MIN} ký tự`) })
export const manualBpSchema = z.object({
  sys: z.coerce.number({ message: 'Vui lòng nhập số' }).int().min(60, 'Tâm thu cần từ 60 đến 260').max(260, 'Tâm thu cần từ 60 đến 260'),
  dia: z.coerce.number({ message: 'Vui lòng nhập số' }).int().min(30, 'Tâm trương cần từ 30 đến 160').max(160, 'Tâm trương cần từ 30 đến 160'),
  pulse: z.union([z.literal(''), z.coerce.number().int().min(30, 'Mạch từ 30 đến 220').max(220, 'Mạch từ 30 đến 220')]).optional(),
}).refine((v) => v.sys > v.dia, { message: 'Tâm thu phải lớn hơn tâm trương', path: ['sys'] })
