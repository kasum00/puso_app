import { mockServices } from './mocks'
import type { Services } from './interfaces'

/** Điểm duy nhất chọn implementation. Thay bằng REST client khi có backend. */
export const services: Services = mockServices
