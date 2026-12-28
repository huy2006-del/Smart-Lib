import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { thanhToanThu } from './thanh-toan-thu/plugin.ts'

// `npm run dev` không qua Traefik: chuyển /api sang BE 1 chạy ở cổng 8000 (bỏ tiền tố /api như Traefik làm).
export default defineConfig(({ mode }) => {
  // Đọc .env ở gốc repo. Chỉ dùng trong tiến trình Node của Vite, không đưa giá trị nào vào mã chạy trên trình duyệt.
  const env = { ...loadEnv(mode, '..', ''), ...process.env }
  const be1 = env.BE1_URL ?? 'http://localhost:8000'
  return {
    plugins: [react(), thanhToanThu({ be1, token: env.SERVICE_TOKEN ?? 'dev-service-token' })],
    server: {
      port: 5174,
      proxy: { '/api': { target: be1, rewrite: (p: string) => p.replace(/^\/api/, '') } },
    },
  }
})
