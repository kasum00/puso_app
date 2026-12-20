/**
 * Tài khoản do người dùng tự đăng ký trong BẢN DEMO/OFFLINE.
 * Chỉ lưu danh tính (tên, số điện thoại, email) và băm mật khẩu có muối trong localStorage để đăng nhập lại được
 * sau khi tắt app. KHÔNG lưu dữ liệu sức khỏe ở đây (chiều cao, cân nặng, số đo… chỉ nằm trong sessionStorage của bản demo).
 */
export interface StoredAccount { id: string; fullName: string; phone: string; email: string; salt: string; hash: string }
const KEY = 'puso-demo-account'

export const loadAccount = (): StoredAccount | null => { try { const s = localStorage.getItem(KEY); return s ? (JSON.parse(s) as StoredAccount) : null } catch { return null } }
export const saveAccount = (a: StoredAccount) => { try { localStorage.setItem(KEY, JSON.stringify(a)) } catch { /* bộ nhớ bị chặn: tài khoản chỉ sống trong phiên */ } }

export async function hashPassword(pw: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pw}`)
  const subtle = globalThis.crypto?.subtle
  if (subtle) { const d = await subtle.digest('SHA-256', data); return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('') }
  let h = 2166136261; for (const b of data) { h ^= b; h = Math.imul(h, 16777619) }
  return `fnv${(h >>> 0).toString(16)}`
}
export const newSalt = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
