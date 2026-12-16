import { defineConfig, devices } from '@playwright/test'

/**
 * Kiểm thử giao diện trên cả cụm Docker Compose (Traefik → web + BE 1 + Postgres).
 * Mặc định chạy vào http://localhost (cổng 80 của Traefik). Đổi bằng PLAYWRIGHT_BASE_URL.
 */
export default defineConfig({
  testDir: './tests-e2e',
  globalSetup: './tests-e2e/chuan-bi.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost',
    trace: 'on-first-retry',
    locale: 'vi-VN',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
