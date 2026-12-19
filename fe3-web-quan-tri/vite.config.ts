import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `npm run dev` không qua Traefik: chuyển /api sang BE 1 chạy ở cổng 8000 (bỏ tiền tố /api như Traefik làm).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.BE1_URL ?? 'http://localhost:8000',
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
