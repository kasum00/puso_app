import { describe, expect, it, vi, afterEach } from 'vitest'
import { askGeminiDirect, KNOWLEDGE } from '@/services/ai/geminiDirect'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('askGeminiDirect', () => {
  it('bundles the stroke knowledge base', () => { expect(KNOWLEDGE.length).toBe(7); expect(KNOWLEDGE.every((d) => d.text.length > 100)).toBe(true) })
  it('blocks personal data before anything is sent', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    const r = await askGeminiDirect('Số của tôi là 0912345678, đột quỵ là gì?')
    expect(r.text).toMatch(/thông tin cá nhân/); expect(f).not.toHaveBeenCalled()
  })
  it('answers an emergency description without calling the model', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    const r = await askGeminiDirect('Bố tôi đang méo miệng, nói khó, yếu liệt một bên')
    expect(r.text).toMatch(/115/); expect(f).not.toHaveBeenCalled()
  })
})
