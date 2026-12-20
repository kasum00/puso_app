import { describe, it, expect, beforeEach } from 'vitest'
import { mockServices } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'

describe('tài khoản demo dùng thông tin người dùng nhập', () => {
  beforeEach(() => { sessionStorage.clear(); useMockDb.getState().reset(); useMockDb.setState({ sessionUserId: null, account: null, pendingAccount: null }) })
  it('chỉ tài khoản mẫu đăng nhập được', async () => {
    await expect(mockServices.auth.login('0911 222 333', 'matkhau1')).rejects.toThrow()
    await expect(mockServices.auth.login('0900000001', 'sai-mat-khau')).rejects.toThrow()
    const r = await mockServices.auth.login('0900 000 001', 'Puso@2026')
    expect(r.user.phone).toBe('0900 000 001')
    expect((await mockServices.auth.getSession())?.user.fullName).toContain('Minh Anh')
  })
  it('đăng ký rồi xác thực OTP thì hiện tên và số đã nhập', async () => {
    await mockServices.auth.register({ fullName: 'Trần Văn B', phone: '0988 111 222', email: '', password: 'matkhau1' } as never)
    await mockServices.auth.verifyOtp('123456')
    const u = (await mockServices.auth.getSession())!.user
    expect(u.fullName).toBe('Trần Văn B'); expect(u.phone).toBe('0988 111 222'); expect(u.shortName).toBe('B')
  })
})
