import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// `npm run dev` không qua Traefik: chuyển /api sang BE 1 chạy ở cổng 8000 (bỏ tiền tố /api như Traefik làm).
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.BE1_URL ?? loadEnv(mode, '..', 'BE1_URL').BE1_URL ?? 'http://127.0.0.1:8000',
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
}))
