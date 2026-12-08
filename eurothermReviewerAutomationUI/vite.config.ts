import react from '@vitejs/plugin-react'
import { defineConfig, type ProxyOptions } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// The Report Runner server (D:\Ceiyone\ReportRunner\server.py) does the work; this page only calls its /api.
const RUNNER = 'http://127.0.0.1:8780'
const DEV_PORT = 5173
const PREVIEW_PORT = 4173

// The server accepts requests only from its own address. Requests from this page arrive with
// Origin http://localhost:5173 (or :4173), so the proxy presents them as same-origin.
// Requests from any other origin keep their Origin header and the server refuses them.
const OWN_ORIGIN = new RegExp(`^http://(localhost|127\\.0\\.0\\.1):(${DEV_PORT}|${PREVIEW_PORT})$`)

const api: ProxyOptions = {
  target: RUNNER,
  changeOrigin: true, // Host: 127.0.0.1:8780, as the server requires.
  configure(proxy) {
    proxy.on('proxyReq', (proxyReq, req) => {
      if (OWN_ORIGIN.test(req.headers.origin || '')) proxyReq.removeHeader('origin')
    })
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: DEV_PORT, strictPort: true, proxy: { '/api': api } },
  preview: { host: '127.0.0.1', port: PREVIEW_PORT, strictPort: true, proxy: { '/api': api } },
})
