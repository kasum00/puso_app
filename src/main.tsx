import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './styles/index.css'
import './demoBoot'
import { Providers, queryClient } from '@/app/providers'
import { router } from '@/app/router'
import { apiMode } from '@/services'
import { resetHttpState } from '@/services/http'
import { session } from '@/services/http/client'
import { useChat } from '@/stores/chat'
import { useUi } from '@/stores/ui'

// Bản cũ lưu dữ liệu sức khỏe mô phỏng trong localStorage (bền vững, dùng chung giữa phiên). Nay chuyển sang sessionStorage → xóa bản cũ.
try { localStorage.removeItem('puso-demo-db-v1'); localStorage.removeItem('puso-demo-db') } catch { /* trình duyệt chặn storage */ }

// Logout, SESSION_REVOKED or a failed refresh (any tab): drop every cached health datum, the chat and per-session state, then go to /welcome.
if (apiMode === 'http') {
  session.onEnd(() => { queryClient.clear(); useChat.getState().clear(); useUi.getState().setActiveMember('self'); resetHttpState(); void router.navigate('/welcome', { replace: true }) })
}

// Bản demo (mock): số điện thoại mẫu của người thân/bệnh viện không được gọi thật. Chỉ 115 và đường dây hỗ trợ được gọi.
if (apiMode === 'mock') {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href^="tel:"]') as HTMLAnchorElement | null
    if (!a) return
    const num = a.getAttribute('href')!.slice(4)
    if (num === '115' || num === '19006868') return
    e.preventDefault()
    useUi.getState().showToast('Bản demo: không gọi thật tới số điện thoại mẫu', 'info')
  }, true)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><Providers><RouterProvider router={router} /></Providers></StrictMode>,
)
