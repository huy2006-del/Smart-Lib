import { expect, type Page, test } from '@playwright/test'
import { chuanBi, EMAIL, sql } from './chuan-bi'

/** Trang chạy riêng phần 05. Khi App.tsx đã gắn <NhapTaiLieu /> thì đổi thành '/'. */
const TRANG = '/src/05-nhap-tai-lieu/xem-thu.html'

async function moPhan05(page: Page, duong = '#/nhap-tai-lieu') {
  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByLabel('Email sinh viên').fill(EMAIL)
  await page.getByRole('dialog').getByRole('button', { name: 'Đăng nhập' }).click()
  await expect(page.getByRole('button', { name: 'Đăng xuất' })).toBeVisible()
  await page.goto(TRANG + duong)
}

/** Ảnh thật có đánh số, vẽ bằng canvas của trình duyệt. */
async function anh(page: Page, so: number, mimeType: 'image/png' | 'image/jpeg' = 'image/png', name = `trang-${so}.png`) {
  const b64 = await page.evaluate(
    ([so, loai]) => {
      const c = document.createElement('canvas')
      c.width = 300
      c.height = 400
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 300, 400)
      g.fillStyle = '#066d62'
      g.font = '200px sans-serif'
      g.fillText(String(so), 60, 270)
      return c.toDataURL(loai as string).split(',')[1]
    },
    [so, mimeType] as const,
  )
  return { name, mimeType, buffer: Buffer.from(b64, 'base64') }
}
const chon = (page: Page, teps: { name: string; mimeType: string; buffer: Buffer }[]) => page.locator('input[type=file]').setInputFiles(teps)
const khongTranNgang = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
/** Gọi API bằng chính phiên đang đăng nhập trên trang. */
const api = <T>(page: Page, path: string, body?: unknown) =>
  page.evaluate(
    async ([path, body]) => {
      const { access_token } = JSON.parse(sessionStorage.getItem('smartlib.ban-doc.phien')!)
      const r = await fetch(`/api${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access_token}`, 'Idempotency-Key': crypto.randomUUID() },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!r.ok) throw new Error(await r.text())
      return r.json()
    },
    [path, body] as const,
  ) as Promise<T>

test.describe('Gộp ảnh', () => {
  test.beforeEach(() => chuanBi())

  test('sắp thứ tự rồi gộp, xem trước đúng tệp PDF, tải lại trang vẫn mở được', async ({ page }) => {
    await moPhan05(page)
    // Ảnh JPG đặt đuôi .png: vẫn nhận, vì loại lấy theo nội dung
    await chon(page, [await anh(page, 1), await anh(page, 2, 'image/jpeg'), await anh(page, 3)])
    await expect(page.getByTestId('anh')).toHaveCount(3)
    await page.getByRole('button', { name: 'Đưa trang-3.png lên trước' }).click()
    await expect(page.getByTestId('anh').nth(1)).toContainText('trang-3.png')
    await page.getByLabel('Tên tệp').fill('Ghi chú buổi 5')

    const idTheoTen: Record<string, string> = {}
    page.on('response', async (r) => {
      if (r.url().endsWith('/api/print-files') && r.status() === 201)
        idTheoTen[r.request().postDataJSON().original_name] = (await r.json()).file_id
    })
    const gop = page.waitForRequest('**/print-files/merge-images')
    await page.getByRole('button', { name: 'Gộp và xem trước' }).click()
    const { file_ids } = (await gop).postDataJSON()

    await expect(page.getByRole('heading', { name: 'Ghi chú buổi 5.pdf' })).toBeVisible()
    expect(file_ids).toEqual(['trang-1.png', 'trang-3.png', 'trang-2.png'].map((t) => idTheoTen[t]))
    await expect(page.getByText(/^3 trang/)).toBeVisible()
    const pdf = page.getByRole('link', { name: 'Mở tệp PDF' })
    const dau = await pdf.evaluate(async (a: HTMLAnchorElement) => (await (await fetch(a.href)).text()).slice(0, 5))
    expect(dau).toBe('%PDF-')
    await khongTranNgang(page)

    await page.reload()
    await expect(page.getByText(/^3 trang/)).toBeVisible()
  })

  test('chặn trước khi tải: dưới 2 ảnh, sai loại, ảnh hỏng, quá 30 ảnh', async ({ page }) => {
    await moPhan05(page)
    const mot = await anh(page, 1)
    const nut = page.getByRole('button', { name: 'Gộp và xem trước' })
    await chon(page, [mot, { name: 'bai.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }])
    await expect(page.getByText('Không thêm bai.pdf: chỉ nhận ảnh JPG hoặc PNG.')).toBeVisible()
    await expect(page.getByText('Chọn ít nhất 2 ảnh để gộp.')).toBeVisible()
    await expect(nut).toBeDisabled()

    await chon(page, [{ name: 'hong.png', mimeType: 'image/png', buffer: mot.buffer.subarray(0, 20) }])
    await expect(page.getByText(/Không đọc được hong\.png/)).toBeVisible()
    await expect(nut).toBeDisabled()
    await page.getByRole('button', { name: 'Xóa hong.png' }).click()

    await chon(page, Array.from({ length: 31 }, (_, i) => ({ ...mot, name: `a${i}.png` })))
    await expect(page.getByTestId('anh')).toHaveCount(30)
    await expect(page.getByText('Đã bỏ 2 ảnh vì mỗi tệp tối đa 30 ảnh.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Thêm ảnh' })).toBeDisabled()
    await expect(nut).toBeEnabled()
  })

  test('lỗi giữa chừng: nói lý do, giữ danh sách, gộp lại không tải lại ảnh đã lên', async ({ page }) => {
    await moPhan05(page)
    await chon(page, [await anh(page, 1), await anh(page, 2)])
    await page.route('**/print-files/merge-images', (r) =>
      r.fulfill({ status: 503, json: { code: 'SCAN_UNAVAILABLE', message: 'Hệ thống quét virus đang không sẵn sàng' } }),
    )
    await page.getByRole('button', { name: 'Gộp và xem trước' }).click()
    await expect(page.getByRole('alert')).toContainText('Hệ thống quét virus đang không sẵn sàng')
    await expect(page.getByTestId('anh')).toHaveCount(2)

    await page.unroute('**/print-files/merge-images')
    let taiLai = 0
    page.on('request', (r) => r.url().includes('/dev-storage/') && r.method() === 'PUT' && taiLai++)
    await page.getByRole('button', { name: 'Gộp và xem trước' }).click()
    await expect(page.getByText(/^2 trang/)).toBeVisible()
    expect(taiLai).toBe(0)
  })
})

test('chưa đồng ý xử lý dữ liệu thì báo rõ và chỉ chỗ đồng ý', async ({ page }) => {
  await chuanBi({ dongY: false })
  await page.goto('/')
  await moPhan05(page)
  await chon(page, [await anh(page, 1), await anh(page, 2)])
  await page.getByRole('button', { name: 'Gộp và xem trước' }).click()
  await expect(page.getByRole('alert').getByRole('link', { name: 'Xem và đồng ý' })).toHaveAttribute('href', '#/tai-khoan/du-lieu')
})

test('chi tiết lệnh in: mở từ danh sách, tự cập nhật trạng thái, hiện nhật ký máy in', async ({ page }) => {
  await chuanBi()
  await moPhan05(page)
  await chon(page, [await anh(page, 1), await anh(page, 2)])
  await page.getByRole('button', { name: 'Gộp và xem trước' }).click()
  await expect(page.getByText(/^2 trang/)).toBeVisible()
  const file_id = new URL(page.url()).hash.split('/').pop()

  const [coSo] = await api<{ id: string }[]>(page, '/campuses')
  const gia = await api<{ quote_id: string }>(page, '/print-jobs/quote', { file_id, campus_id: coSo.id, copies: 10, paper_size: 'A4', color: 'BW', duplex: false })
  const lenh = await api<{ id: string; code: string }>(page, '/print-jobs', { quote_id: gia.quote_id })
  try {
    await page.getByRole('link', { name: 'Lệnh in của tôi' }).click()
    await page.getByRole('link', { name: new RegExp(lenh.code) }).click()
    await expect(page.getByRole('heading', { name: `Lệnh ${lenh.code}` })).toBeVisible()
    await expect(page.getByRole('status')).toHaveText('Chờ thanh toán')
    await expect(page.getByText('10 bản · A4 · đen trắng · một mặt')).toBeVisible()
    await expect(page.getByText('Đã in 0/20')).toBeVisible()
    await page.getByRole('link', { name: 'Xem tệp in' }).click()
    await expect(page.getByText(/^2 trang/)).toBeVisible()
    await page.goBack()

    // Không bấm gì: màn tự hỏi lại BE 1. Ghi nhật ký trước vì lệnh kết thúc thì màn ngừng hỏi
    await sql(`INSERT INTO print_event (event_id, job_id, event_type, sheets, occurred_at) VALUES ($1, $2, 'JAM', 7, now())`, [`e2e4-${lenh.id}`, lenh.id])
    await sql(`UPDATE print_job SET status = 'PARTIAL', status_reason = 'JAM', sheets_printed = 7, finished_at = now() WHERE id = $1`, [lenh.id])
    await expect(page.getByRole('status')).toHaveText('In dở', { timeout: 10_000 })
    await expect(page.getByText('Đã in 7/20 tờ, bạn chỉ trả tiền phần đã in.')).toBeVisible()
    await expect(page.getByText('Máy bị kẹt giấy, 7 tờ')).toBeVisible()
    await khongTranNgang(page)
  } finally {
    // Trả lệnh về trước khi in rồi hủy qua API để BE 1 nhả lại tờ miễn phí
    await sql(`DELETE FROM print_event WHERE job_id = $1`, [lenh.id])
    await sql(`UPDATE print_job SET status = 'AWAITING_PAYMENT', status_reason = NULL, sheets_printed = 0, finished_at = NULL WHERE id = $1`, [lenh.id])
    await api(page, `/print-jobs/${lenh.id}/cancel`, {})
  }
})

test('mở lệnh in không có hoặc của người khác thì báo không tìm thấy', async ({ page }) => {
  await chuanBi()
  await moPhan05(page, '#/lenh-in/P-00000')
  await expect(page.getByRole('alert')).toContainText('Không tìm thấy lệnh in')
})
