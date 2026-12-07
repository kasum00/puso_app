import { mockServices } from './mocks'
import { CONNECTED_GROUPS, buildHttpServices } from './http'
import type { Services } from './interfaces'

/**
 * The ONE place the implementation is chosen (FRONTEND_API_MAPPING §1). `VITE_API_MODE=mock` (default; the frozen RC and every existing test) or `http`.
 * In http mode, `VITE_API_GROUPS` (comma list; default: every group the backend serves in this build) picks the groups served by the API; the
 * remaining groups stay on the mock and are listed in `unconnectedGroups` so nothing pretends to be connected.
 */
export const apiMode: 'mock' | 'http' = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'
const requested = String(import.meta.env.VITE_API_GROUPS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
export const connectedGroups: string[] = apiMode === 'http' ? (requested.length ? requested.filter((g) => (CONNECTED_GROUPS as string[]).includes(g)) : [...CONNECTED_GROUPS]) : []
export const unconnectedGroups: string[] = apiMode === 'http' ? Object.keys(mockServices).filter((g) => !connectedGroups.includes(g)) : Object.keys(mockServices)

// Mock adapters and synthetic data must never reach a real deployment unnoticed: a production build in http mode refuses to start while any group
// is still on the mock, unless the operator says so explicitly (VITE_ALLOW_MOCK_GROUPS=true) — e.g. a staging review build.
if (apiMode === 'http' && import.meta.env.PROD && unconnectedGroups.length > 0 && import.meta.env.VITE_ALLOW_MOCK_GROUPS !== 'true') {
  throw new Error(`Bản build http ở production không được dùng mock cho: ${unconnectedGroups.join(', ')}. Đặt VITE_ALLOW_MOCK_GROUPS=true chỉ cho bản review.`)
}

/** True only in an explicit review build: unconnected groups then show LABELLED sample data (see `MockDataBanner`). Otherwise they fail as "chưa kết nối". */
export const mockAllowed = apiMode === 'http' && import.meta.env.VITE_ALLOW_MOCK_GROUPS === 'true'
export const services: Services = apiMode === 'http' ? buildHttpServices(mockServices, connectedGroups, mockAllowed) : mockServices
