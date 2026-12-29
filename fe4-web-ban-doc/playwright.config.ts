import { defineConfig, devices } from '@playwright/test'

/** Chạy với BE 1 và Postgres thật; tự bật `npm run dev` (cần bản dev vì bài trả phạt dùng thanh toán thử). */
export default defineConfig({
  testDir: './tests-e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: 'http://localhost:5174', trace: 'on-first-retry', locale: 'vi-VN' },
  webServer: { command: 'npm run dev', env: { VITE_TEST_PAYMENT: 'true' }, url: 'http://localhost:5174', reuseExistingServer: true },
  projects: [
    { name: 'may-tinh', use: { ...devices['Desktop Chrome'] } },
    { name: 'dien-thoai', use: { ...devices['Pixel 7'] } },
  ],
})
