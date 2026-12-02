import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './styles/index.css'
import { Providers } from '@/app/providers'
import { router } from '@/app/router'

// Bản cũ lưu dữ liệu sức khỏe mô phỏng trong localStorage (bền vững, dùng chung giữa phiên). Nay chuyển sang sessionStorage → xóa bản cũ.
try { localStorage.removeItem('puso-demo-db-v1'); localStorage.removeItem('puso-demo-db') } catch { /* trình duyệt chặn storage */ }

createRoot(document.getElementById('root')!).render(
  <StrictMode><Providers><RouterProvider router={router} /></Providers></StrictMode>,
)
