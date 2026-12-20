import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * Chỉ giữ những thứ người nhà tự tạo trên CHÍNH máy này cho lời nhắc thuốc: câu nhắc, tên người ghi âm, ảnh vỉ thuốc thật.
 * Không có số liệu sức khỏe nào ở đây: cữ thuốc, số đo, bữa ăn… đều đọc từ máy chủ PUSO.
 * Khóa = tên thuốc viết thường (cữ thuốc trên máy chủ mang tên thuốc).
 */
export const medKey = (name: string) => name.trim().toLowerCase()
interface VoiceState {
  voices: Record<string, { by: string; script: string; recorded: boolean }>
  pillPhoto: Record<string, string>
  setVoice: (key: string, v: { by: string; script: string; recorded: boolean }) => void
  setPillPhoto: (key: string, url: string) => void
}
export const useVoice = create<VoiceState>()(persist((set) => ({
  voices: {}, pillPhoto: {},
  setVoice: (key, v) => set((s) => ({ voices: { ...s.voices, [key]: v } })),
  setPillPhoto: (key, url) => set((s) => ({ pillPhoto: { ...s.pillPhoto, [key]: url } })),
}), { name: 'puso-voice-v2' }))
export const defaultScript = (med: string) => `Đến giờ uống ${med} rồi ạ. Uống xong bấm nút xanh cho con yên tâm nhé.`

/* ───────── Giọng người thân: lưu trong IndexedDB của máy này ───────── */
const DB = 'puso-voice'; const STORE = 'clips'
const open = () => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
export async function saveClip(key: string, blob: Blob) { const db = await open(); await new Promise<void>((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(blob, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error) }) }
export async function loadClip(key: string): Promise<Blob | undefined> {
  try { const db = await open(); return await new Promise((res, rej) => { const t = db.transaction(STORE, 'readonly'); const g = t.objectStore(STORE).get(key); g.onsuccess = () => res(g.result as Blob | undefined); g.onerror = () => rej(g.error) }) } catch { return undefined }
}
