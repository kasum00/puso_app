import { mockServices } from './mocks'
import { CONNECTED_GROUPS, buildHttpServices } from './http'
import type { Services } from './interfaces'

/**
 * The ONE place the implementation is chosen (FRONTEND_API_MAPPING §1). `VITE_API_MODE=mock` (default; the frozen RC and every existing test) or `http`.
 * In http mode, `VITE_API_GROUPS` (comma list; default: every group in this build) picks the groups served by the API; any other group fails explicitly
 * (never mock) and is listed in `unconnectedGroups`.
 */
export const apiMode: 'mock' | 'http' = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'
const requested = String(import.meta.env.VITE_API_GROUPS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
export const connectedGroups: string[] = apiMode === 'http' ? (requested.length ? requested.filter((g) => (CONNECTED_GROUPS as string[]).includes(g)) : [...CONNECTED_GROUPS]) : []
export const unconnectedGroups: string[] = apiMode === 'http' ? Object.keys(mockServices).filter((g) => !connectedGroups.includes(g)) : Object.keys(mockServices)

// http mode NEVER serves mock data: a group that is not connected fails as "chưa kết nối" (strict proxy). Mock fixtures exist only in `VITE_API_MODE=mock`.
export const mockAllowed = false
export const services: Services = apiMode === 'http' ? buildHttpServices(mockServices, connectedGroups, mockAllowed) : mockServices
