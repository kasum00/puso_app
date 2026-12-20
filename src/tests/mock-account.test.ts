import { describe, it, expect, beforeEach } from 'vitest'
import { mockServices } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'

describe('tài khoản demo dùng thông tin người dùng nhập', () => {
  beforeEach(() => { sessionStorage.clear(); useMockDb.getState().reset(); useMockDb.setState({ sessionUserId: null, account: null, pendingAccount: null }) })
  it('đăng nhập bằng số điện thoại nào thì hiện số đó', async () => {
    const r = await mockServices.auth.login('0911 222 333', 'matkhau1')
    expect(r.user.phone).toBe('0911 222 333')
    expect((await mockServices.auth.getSession())?.user.phone).toBe('0911 222 333')
  })
  it('đăng ký rồi xác thực OTP thì hiện tên và số đã nhập', async () => {
    await mockServices.auth.register({ fullName: 'Trần Văn B', phone: '0988 111 222', email: '', password: 'matkhau1' } as never)
    await mockServices.auth.verifyOtp('123456')
    const u = (await mockServices.auth.getSession())!.user
    expect(u.fullName).toBe('Trần Văn B'); expect(u.phone).toBe('0988 111 222'); expect(u.shortName).toBe('B')
  })
})
