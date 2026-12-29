import { expect, type Page, test } from '@playwright/test'
import { chuanBi, EMAIL, sql } from './chuan-bi'

async function dangNhap(page: Page, duong = '') {
  await page.goto(`/${duong}`)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByLabel('Email sinh viên').fill(EMAIL)
  await page.getByRole('dialog').getByRole('button', { name: 'Đăng nhập' }).click()
  // Tên người dùng bị ẩn trên màn nhỏ nên nhận biết đã đăng nhập bằng nút Đăng xuất
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible()
}
const dong = (page: Page, loai: string, ten: string) => page.getByTestId(loai).filter({ hasText: ten })
const khongTranNgang = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

test('tra cứu danh mục, xem tồn kho và mở đúng đầu sách để đặt trước', async ({ page }) => {
  await chuanBi()
  await dangNhap(page)
  await page.getByRole('button', { name: 'Khám phá sách' }).click()
  await page.getByRole('combobox', { name: 'Tìm trong bộ sưu tập' }).fill('he dieu hanh')
  await page.getByRole('option', { name: /Hệ điều hành/ }).first().click()
  await expect(page.locator('.fo-stock')).toContainText('Cơ sở')
  await page.getByRole('button', { name: 'Xem và đặt trước' }).click()
  await expect(page.getByRole('heading', { name: 'Hệ điều hành' })).toBeVisible()
  await page.getByRole('link', { name: 'Lệnh in' }).click()
  await expect(page.getByText(/tờ miễn phí/).first()).toBeVisible()
  await page.getByRole('link', { name: 'Dữ liệu cá nhân' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Tải dữ liệu cá nhân (JSON)' }).click()
  expect((await download).suggestedFilename()).toBe('smart-lib-du-lieu-ca-nhan.json')
})

test.describe('Đồng ý xử lý dữ liệu', () => {
  test.beforeEach(() => chuanBi({ dongY: false }))

  test('để sau thì vẫn xem được tài khoản nhưng không đặt trước được, đồng ý xong thì mở lại', async ({ page }) => {
    await dangNhap(page)
    await expect(page.getByRole('heading', { name: 'Đồng ý xử lý dữ liệu' })).toBeVisible()
    await expect(page.getByText('Phiên bản 2026-09')).toBeVisible()
    await page.getByRole('button', { name: 'Để sau' }).click()
    await expect(page.getByRole('heading', { name: 'Sách đang mượn' })).toBeVisible()
    await expect(page.getByText('Bạn chưa đồng ý xử lý dữ liệu')).toBeVisible()

    const [{ title_id }] = await sql(`SELECT title_id FROM copy WHERE barcode = 'E2E4-4'`)
    await page.goto(`/#/dat-truoc/${title_id}`)
    await page.getByText('Bạn cần đồng ý xử lý dữ liệu trước khi đặt trước').waitFor()
    await expect(page.getByRole('button', { name: 'Đặt trước', exact: true })).toHaveCount(0)

    await page.getByRole('button', { name: 'Xem và đồng ý' }).click()
    await page.getByRole('button', { name: 'Tôi đồng ý' }).click()
    await expect(page.getByRole('button', { name: 'Đặt trước', exact: true })).toBeVisible()
    expect(await sql(`SELECT 1 FROM consent_record r JOIN app_user u ON u.id = r.user_id WHERE u.email = $1`, [EMAIL])).toHaveLength(1)
  })

  test('đồng ý từ mục Dữ liệu cá nhân báo thành công', async ({ page }) => {
    await dangNhap(page)
    await page.getByRole('button', { name: 'Để sau' }).click()
    await page.getByRole('link', { name: 'Dữ liệu cá nhân' }).click()
    await page.getByRole('button', { name: 'Tôi đồng ý' }).click()
    await expect(page.getByRole('status')).toContainText('Đã ghi nhận bạn đồng ý phiên bản 2026-09')
  })
})

test.describe('Tài khoản', () => {
  test.beforeEach(() => chuanBi())

  test('gia hạn: thành công, có người đặt trước, quá hạn, hết lượt', async ({ page }) => {
    await dangNhap(page)
    await expect(dong(page, 'luot-muon', 'Clean Code')).toContainText('Quá hạn 3 ngày')
    await expect(dong(page, 'luot-muon', 'Clean Code')).toContainText('Đã quá hạn, vui lòng trả sách')

    await page.getByRole('button', { name: 'Gia hạn Mạng máy tính' }).click()
    const ok = dong(page, 'luot-muon', 'Mạng máy tính')
    await expect(ok.getByRole('status')).toContainText('Đã gia hạn. Hạn trả mới')
    await expect(ok).toContainText('Còn 21 ngày')
    await expect(ok).toContainText('Đã hết lượt gia hạn')

    await page.getByRole('button', { name: 'Gia hạn Toán rời rạc' }).click()
    const chan = dong(page, 'luot-muon', 'Toán rời rạc')
    await expect(chan.getByRole('alert')).toContainText('Sách đang có người đặt trước')
    await expect(chan).toContainText('Còn 2 ngày')
    await khongTranNgang(page)
  })

  test('đặt trước: tìm sách, đặt, đặt trùng bị từ chối, hủy', async ({ page }) => {
    await dangNhap(page)
    await page.getByRole('link', { name: 'Đặt trước' }).click()
    await page.getByLabel('Tìm sách để đặt trước').fill('Hệ điều hành')
    await page.getByRole('button', { name: 'Tìm' }).click()
    await page.getByRole('link', { name: /Hệ điều hành/ }).click()
    await expect(page.getByText('Hạn trả sớm nhất')).toBeVisible()
    await page.getByRole('button', { name: 'Đặt trước', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Bạn đứng thứ 1 trong hàng chờ')

    await page.reload()
    await page.getByRole('button', { name: 'Đặt trước', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Bạn đã có một lượt đặt trước đang mở')

    await page.getByRole('link', { name: 'Đặt trước của tôi' }).click()
    await expect(dong(page, 'dat-truoc', 'Hệ điều hành')).toContainText('Thứ 1 trong hàng chờ')
    await page.getByRole('button', { name: 'Hủy đặt trước Hệ điều hành' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Hủy đặt trước' }).click()
    await expect(page.getByRole('status')).toContainText('Đã hủy đặt trước')
    await expect(dong(page, 'dat-truoc', 'Hệ điều hành')).toHaveCount(0)
    await khongTranNgang(page)
  })

  test('đặt trước khi sách vừa được trả: báo có sẵn và cập nhật số bản', async ({ page }) => {
    const [{ title_id }] = await sql(`SELECT title_id FROM copy WHERE barcode = 'E2E4-4'`)
    await dangNhap(page, `#/dat-truoc/${title_id}`)
    await page.getByRole('button', { name: 'Đặt trước', exact: true }).waitFor()
    await sql(`UPDATE copy SET status = 'AVAILABLE' WHERE barcode = 'E2E4-4'`)
    await page.getByRole('button', { name: 'Đặt trước', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Sách đang có sẵn tại cơ sở')
    await expect(page.getByText('Còn 1/1')).toBeVisible()
  })

  test('phí phạt: đóng giữa chừng vẫn chưa trả, trả thử thành công thì chuyển sang đã trả', async ({ page }) => {
    await dangNhap(page, '#/tai-khoan/phi-phat')
    await expect(dong(page, 'khoan-phat', 'Clean Code')).toContainText('Trả sách trước')
    const tra = page.getByRole('button', { name: /^Trả 5\.000đ/ })
    await tra.click()
    await expect(page.getByRole('img', { name: 'Mã VietQR để trả phí phạt' })).toBeVisible()
    await page.getByRole('button', { name: 'MoMo' }).click()
    await expect(page.getByRole('link', { name: 'Mở MoMo để trả' })).toHaveAttribute('href', /^https:/)
    await page.getByRole('button', { name: 'Đóng' }).click()
    await expect(page.getByRole('alert')).toContainText('khoản phạt vẫn chưa trả')

    await tra.click()
    await page.getByRole('button', { name: 'Giả lập đã trả tiền' }).click()
    await expect(page.getByRole('status')).toContainText('Đã nhận 5.000đ')
    await expect(tra).toHaveCount(0)
    await expect(page.getByText(/^Đã trả \d/)).not.toHaveCount(0)
    await khongTranNgang(page)
  })

  test('phí phạt: giao dịch hết hạn và cổng thanh toán lỗi đều giữ nguyên khoản phạt', async ({ page }) => {
    await dangNhap(page, '#/tai-khoan/phi-phat')
    const tra = page.getByRole('button', { name: /^Trả 5\.000đ/ })
    await page.route('**/api/fines/*/pay', async (r) => {
      const res = await r.fetch()
      const b = await res.json()
      b.payment.expires_at = new Date(Date.now() - 1000).toISOString()
      await r.fulfill({ response: res, json: b })
    })
    await tra.click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Giao dịch đã hết hạn')
    await page.getByRole('button', { name: 'Đóng' }).click()

    await page.unroute('**/api/fines/*/pay')
    await page.route('**/api/fines/*/pay', (r) =>
      r.fulfill({ status: 503, json: { code: 'PAYMENT_UNAVAILABLE', message: 'Cổng thanh toán đang bận, thử lại sau' } }),
    )
    await tra.click()
    await expect(page.getByRole('alert')).toContainText('Cổng thanh toán đang bận')
    await expect(tra).toBeVisible()
  })

  test('access token hết hạn thì tự làm mới; phiên hỏng hẳn thì về đăng nhập và nói lý do', async ({ page }) => {
    await dangNhap(page)
    await dong(page, 'luot-muon', 'Mạng máy tính').waitFor()
    const sua = (k: string[]) =>
      page.evaluate((k) => {
        const p = JSON.parse(sessionStorage.getItem('smartlib.ban-doc.phien')!)
        for (const x of k) p[x] = 'hong'
        sessionStorage.setItem('smartlib.ban-doc.phien', JSON.stringify(p))
      }, k)
    await sua(['access_token'])
    await page.reload()
    await expect(dong(page, 'luot-muon', 'Mạng máy tính')).toBeVisible()
    await sua(['access_token', 'refresh_token'])
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('Phiên đăng nhập đã hết hạn')
  })
})
