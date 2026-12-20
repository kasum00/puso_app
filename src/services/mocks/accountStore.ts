/**
 * Tài khoản do người dùng tự đăng ký trong BẢN DEMO/OFFLINE.
 * Chỉ lưu danh tính (tên, số điện thoại, email) và băm mật khẩu có muối trong localStorage để đăng nhập lại được
 * sau khi tắt app. KHÔNG lưu dữ liệu sức khỏe ở đây (chiều cao, cân nặng, số đo… nằm trong kho dữ liệu demo riêng của từng tài khoản).
 */
export interface StoredAccount { id: string; fullName: string; phone: string; email: string; salt: string; hash: string }
const KEY = 'puso-demo-accounts'
const LEGACY = 'puso-demo-account'

/** Nhiều tài khoản đăng ký trên cùng một máy (mỗi tài khoản một bản ghi, tìm theo số điện thoại). */
export const loadAccounts = (): StoredAccount[] => {
  try {
    const s = localStorage.getItem(KEY); if (s) return JSON.parse(s) as StoredAccount[]
    const old = localStorage.getItem(LEGACY); return old ? [JSON.parse(old) as StoredAccount] : [] // bản cũ chỉ lưu 1 tài khoản
  } catch { return [] }
}
export const findAccount = (login: string): StoredAccount | null => loadAccounts().find((r) => login === r.id || (!!r.email && login === r.email.toLowerCase())) ?? null
export const saveAccount = (a: StoredAccount) => {
  try { localStorage.setItem(KEY, JSON.stringify([...loadAccounts().filter((r) => r.id !== a.id), a])) } catch { /* bộ nhớ bị chặn: tài khoản chỉ sống trong phiên */ }
}

/** Dữ liệu số đo/hồ sơ của từng tài khoản được giữ riêng, để đổi tài khoản không làm mất dữ liệu của tài khoản kia. */
const dataKey = (id: string) => `puso-demo-data-${id}`
export const saveSnapshot = (id: string, snap: unknown) => { try { localStorage.setItem(dataKey(id), JSON.stringify(snap)) } catch { /* bỏ qua */ } }
export const loadSnapshot = (id: string): Record<string, unknown> | null => { try { const s = localStorage.getItem(dataKey(id)); return s ? JSON.parse(s) : null } catch { return null } }

export async function hashPassword(pw: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pw}`)
  const subtle = globalThis.crypto?.subtle
  if (subtle) { const d = await subtle.digest('SHA-256', data); return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('') }
  let h = 2166136261; for (const b of data) { h ^= b; h = Math.imul(h, 16777619) }
  return `fnv${(h >>> 0).toString(16)}`
}
export const newSalt = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
