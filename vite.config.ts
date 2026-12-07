/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

// Same-origin API in dev/preview: the refresh cookie is `__Host-`, `Secure`, `SameSite=Strict`, so the browser must see the API on the page's own origin.
const apiProxy = { '/api': { target: process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:3000', changeOrigin: false } }

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: true, port: 5173, proxy: apiProxy },
  preview: { proxy: apiProxy },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
})
