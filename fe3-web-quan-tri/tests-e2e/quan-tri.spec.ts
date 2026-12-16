import { expect, type Page, test } from '@playwright/test'
import { maTotp } from './totp'

/** Đăng nhập nhân sự lần đầu: hiện bí mật TOTP, nhập mã 6 số như ứng dụng Authenticator. */
async function dangNhapNhanSu(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('Email nhân sự').fill(email)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  const biMat = await page.getByTestId('bi-mat-totp').textContent()
  expect(biMat).toMatch(/^[A-Z2-7]{16,}$/)
  await page.getByLabel('Mã xác thực 6 số').fill(maTotp(biMat!))
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByTestId('nguoi-dung')).toBeVisible()
}

test('API BE 1 chạy sau Traefik ở /api', async ({ request }) => {
  const r = await request.get('/api/health')
  expect(r.ok()).toBeTruthy()
  expect((await r.json()).status).toBe('ok')
})

test('sinh viên không vào được web quản trị', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Email nhân sự').fill('anh.nm22@truong.edu.vn')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('alert')).toContainText('không phải nhân sự')
})

test('thủ thư đăng nhập có 2FA rồi tra cứu sách', async ({ page }) => {
  await dangNhapNhanSu(page, 'thuthu.cs1@truong.edu.vn')
  await expect(page.getByTestId('nguoi-dung')).toContainText('Thủ thư')
  await page.getByLabel('Từ khóa').fill('học máy')
  await page.getByRole('button', { name: 'Tìm' }).click()
  const hang = page.getByRole('row', { name: /Học máy cơ bản/ })
  await expect(hang).toBeVisible()
  await expect(hang.getByRole('cell').last()).toHaveText(/^\d+$/)
  // Thủ thư không có nút bật sự cố
  await page.getByRole('button', { name: 'In ấn · Sự cố' }).click()
  await expect(page.getByRole('button', { name: 'Bật chế độ sự cố' })).toHaveCount(0)
})

test('quản trị bật rồi tắt chế độ in miễn phí khi sự cố', async ({ page }) => {
  await dangNhapNhanSu(page, 'quantri@truong.edu.vn')
  await page.getByRole('button', { name: 'In ấn · Sự cố' }).click()
  await page.getByRole('button', { name: 'Bật chế độ sự cố' }).click()
  const bao = page.getByRole('status')
  await expect(bao).toContainText('Đang bật')
  await expect(bao).toContainText('Mất kết nối cổng thanh toán')
  await page.getByRole('button', { name: 'Tắt chế độ sự cố' }).click()
  await expect(page.getByText('Không có đợt sự cố nào đang bật.')).toBeVisible()
})
