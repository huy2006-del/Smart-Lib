import { expect, type Page, test } from '@playwright/test'
import { maTotp } from './totp'

/** Đăng nhập nhân sự lần đầu: hiện bí mật TOTP, nhập mã 6 số như ứng dụng Authenticator. */
async function dangNhapNhanSu(page: Page, email: string) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByLabel('Email nhân sự').fill(email)
  await page.getByRole('dialog').getByRole('button', { name: 'Đăng nhập' }).click()
  const biMat = await page.getByTestId('bi-mat-totp').textContent()
  expect(biMat).toMatch(/^[A-Z2-7]{16,}$/)
  await page.getByLabel('Số thứ 1').fill(maTotp(biMat!))
  await expect(page.getByTestId('nguoi-dung')).toBeVisible()
}

test('API BE 1 chạy sau Traefik ở /api', async ({ request }) => {
  const r = await request.get('/api/health')
  expect(r.ok()).toBeTruthy()
  expect((await r.json()).status).toBe('ok')
})

test('sinh viên không vào được web quản trị', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByLabel('Email nhân sự').fill('anh.nm22@truong.edu.vn')
  await page.getByRole('dialog').getByRole('button', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('alert')).toContainText('không phải nhân sự')
})

// Mỗi vai trò một bài: mã TOTP không dùng lại được trong cùng 30 giây nên không đăng nhập lại nhiều lần.
test('thủ thư: tra sách, mượn trả tại quầy, hoàn tiền lệnh in lỗi', async ({ page }) => {
  await dangNhapNhanSu(page, 'thuthu.cs1@truong.edu.vn')
  await expect(page.getByTestId('nguoi-dung')).toContainText('Thủ thư')
  await page.getByRole('button', { name: 'Khám phá sách' }).click()
  await page.getByRole('combobox', { name: 'Tìm trong bộ sưu tập' }).fill('hoc may')
  await page.getByRole('option', { name: /Học máy cơ bản/ }).click()
  await expect(page.locator('.fo-stock')).toContainText('Cơ sở 1')
  await page.getByRole('button', { name: 'Đóng', exact: true }).click()
  await page.getByRole('button', { name: 'Trở lại' }).click()
  const menu = page.getByRole('navigation', { name: 'Chức năng' })
  // Thủ thư không thấy các trang chỉ dành cho quản trị
  await expect(menu.getByRole('button', { name: 'Nhân sự' })).toHaveCount(0)

  await test.step('tra cứu sách và xem bản sách', async () => {
    await menu.getByRole('button', { name: 'Danh mục sách' }).click()
    await page.getByLabel('Từ khóa').fill('học máy')
    await page.getByRole('button', { name: 'Tìm' }).click()
    const hang = page.getByRole('row', { name: /Học máy cơ bản/ })
    await expect(hang.getByRole('cell').last()).toHaveText(/^\d+ \/ \d+$/)
    await hang.getByRole('button', { name: 'Học máy cơ bản' }).click()
    await expect(page.getByRole('table', { name: 'Bản sách' })).toContainText('0100500000')
  })

  await test.step('mượn rồi nhận trả tại quầy', async () => {
    await menu.getByRole('button', { name: 'Quầy mượn/trả' }).click()
    await page.getByLabel('Bạn đọc').fill('23510001')
    await page.getByRole('button', { name: 'Tìm bạn đọc' }).click()
    await expect(page.getByTestId('ban-doc')).toContainText('Trần Văn Bình')
    await page.getByLabel('Mã vạch sách mượn').fill('0100500201')
    await page.getByRole('button', { name: 'Cho mượn' }).click()
    await expect(page.getByText(/Đã cho mượn “Kinh tế vĩ mô”, hạn trả/)).toBeVisible()
    await expect(page.getByRole('table', { name: 'Sách đang mượn' })).toContainText('0100500201')
    await page.getByLabel('Mã vạch sách trả').fill('0100500201')
    await page.getByRole('button', { name: 'Nhận trả' }).click()
    await expect(page.getByText('Đã nhận trả sách, đúng hạn')).toBeVisible()
    await expect(page.getByRole('table', { name: 'Sách đang mượn' })).not.toContainText('0100500201')
  })

  await test.step('hoàn tiền lệnh in kẹt giấy', async () => {
    const ma = process.env.E2E_MA_LENH_IN!
    await menu.getByRole('button', { name: 'Lệnh in' }).click()
    const hang = page.getByRole('row', { name: new RegExp(ma) })
    await expect(hang).toContainText('In lỗi một phần')
    await hang.getByRole('button', { name: 'Hoàn tiền' }).click()
    const form = page.getByTestId('form-hoan-tien')
    await expect(form).toContainText('Có log lỗi máy in')
    await expect(form.getByLabel('Số tiền hoàn')).toHaveValue('1000')
    await form.getByLabel('Lý do hoàn').fill('Kẹt giấy tờ thứ 3')
    await form.getByRole('button', { name: 'Ghi nhận hoàn tiền' }).click()
    await expect(form.getByRole('status')).toContainText('Đã ghi nhận hoàn 1.000 đ')

    await menu.getByRole('button', { name: 'Hoàn tiền in lỗi' }).click()
    await expect(page.getByRole('row', { name: new RegExp(ma) })).toContainText('Kẹt giấy tờ thứ 3')
  })

  await test.step('thủ thư không bật được chế độ sự cố', async () => {
    await menu.getByRole('button', { name: 'Sự cố' }).click()
    await expect(page.getByRole('heading', { name: 'Chế độ in miễn phí khi sự cố' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Bật chế độ sự cố' })).toHaveCount(0)
  })
})

test('quản trị: sự cố, chính sách mượn, nhân sự, cơ sở', async ({ page }) => {
  await dangNhapNhanSu(page, 'quantri@truong.edu.vn')
  const menu = page.getByRole('navigation', { name: 'Chức năng' })

  await test.step('bật rồi tắt chế độ in miễn phí khi sự cố', async () => {
    await menu.getByRole('button', { name: 'Sự cố' }).click()
    await page.getByRole('button', { name: 'Bật chế độ sự cố' }).click()
    const bao = page.getByRole('status')
    await expect(bao).toContainText('Đang bật')
    await expect(bao).toContainText('Mất kết nối cổng thanh toán')
    await expect(bao).toContainText('tối đa 20 tờ/người')
    await page.getByRole('button', { name: 'Tắt chế độ sự cố' }).click()
    await expect(page.getByText('Không có đợt sự cố nào đang bật.')).toBeVisible()
  })

  await test.step('chính sách mượn có nút thêm và kết thúc', async () => {
    await menu.getByRole('button', { name: 'Chính sách mượn' }).click()
    await expect(page.getByRole('button', { name: 'Thêm chính sách' })).toBeVisible()
    await expect(page.getByRole('row', { name: /Sinh viên Sách/ }).first()).toContainText('30')
  })

  await test.step('nhân sự: thấy 2FA của mình đã bật', async () => {
    await menu.getByRole('button', { name: 'Nhân sự' }).click()
    const hang = page.getByRole('row', { name: /quantri@truong.edu.vn/ })
    await expect(hang).toContainText('Quản trị viên')
    await expect(hang).toContainText('Đã bật')
    await expect(page.getByRole('row', { name: /thuthu.cs1@truong.edu.vn/ })).toContainText('Thủ thư')
  })

  await test.step('cơ sở và Wi-Fi', async () => {
    await menu.getByRole('button', { name: 'Cơ sở & Wi-Fi' }).click()
    await expect(page.getByRole('table', { name: 'Cơ sở' })).toContainText('CS1')
  })
})
