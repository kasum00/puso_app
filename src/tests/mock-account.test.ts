import { describe, it, expect, beforeEach } from 'vitest'
import { mockServices } from '@/services/mocks'
import { useMockDb } from '@/services/mocks/db'

describe('tài khoản demo dùng thông tin người dùng nhập', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); useMockDb.getState().reset(); useMockDb.setState({ sessionUserId: null, account: null, pendingAccount: null, blank: false }); localStorage.clear() })
  it('đăng ký xong thì đăng nhập lại được bằng chính tài khoản đó', async () => {
    await mockServices.auth.register({ fullName: 'Lê Thị C', phone: '0977 333 444', email: '', password: 'matkhau-c' } as never)
    await mockServices.auth.verifyOtp('123456')
    await mockServices.auth.logout()
    await expect(mockServices.auth.login('0977333444', 'sai-mat-khau')).rejects.toThrow()
    const r = await mockServices.auth.login('0977 333 444', 'matkhau-c')
    expect(r.user.fullName).toBe('Lê Thị C'); expect(r.user.phone).toBe('0977 333 444')
  })
  it('chỉ tài khoản mẫu hoặc tài khoản đã đăng ký đăng nhập được', async () => {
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
  it('nhiều tài khoản trên cùng máy: mỗi tài khoản giữ dữ liệu riêng, tài khoản mẫu vẫn đăng nhập được', async () => {
    const A = { fullName: 'Phạm Văn A', phone: '0966 111 000', email: '', password: 'mk-a-12345' }
    const B = { fullName: 'Hoàng Thị B', phone: '0966 222 000', email: '', password: 'mk-b-12345' }
    await mockServices.auth.register(A as never); await mockServices.auth.verifyOtp('123456')
    await mockServices.user.saveOnboarding({ sex: 'Nam', birthDate: '1980-01-01', height: '170', weight: '70', blood: 'O+', conditions: [], consents: { vitals: true, ai: true } } as never)
    await mockServices.auth.logout()
    await mockServices.auth.register(B as never); await mockServices.auth.verifyOtp('123456')
    await mockServices.auth.logout()
    expect((await mockServices.auth.login('0966111000', A.password)).user.fullName).toBe('Phạm Văn A')
    expect(useMockDb.getState().account?.body?.height).toBe('170')
    expect((await mockServices.auth.login('0966222000', B.password)).user.fullName).toBe('Hoàng Thị B')
    expect(useMockDb.getState().account?.body).toBeUndefined()
    expect((await mockServices.auth.login('0900000001', 'Puso@2026')).user.fullName).toContain('Minh Anh')
    expect((await mockServices.auth.login('0966111000', A.password)).user.fullName).toBe('Phạm Văn A')
  })
})
