import pg from 'pg'

/**
 * Dữ liệu mẫu cho từng bài. Chỉ đụng tới bản sách có mã vạch E2E4-… và lượt đồng ý của Nguyễn Minh Anh,
 * nên chạy lặp được và không xóa dữ liệu khác trong DB dev.
 */
export const EMAIL = 'anh.nm22@truong.edu.vn'
const SACH = [
  ['E2E4-1', 'Mạng máy tính', 'Andrew Tanenbaum'],
  ['E2E4-2', 'Clean Code (bản dịch)', 'Robert C. Martin'],
  ['E2E4-3', 'Toán rời rạc', 'Nguyễn Đức Nghĩa'],
  ['E2E4-4', 'Hệ điều hành', 'William Stallings'],
  ['E2E4-5', 'Lập trình Python', 'Phạm Văn Trung'],
] as const

export async function sql(q: string, p: unknown[] = []) {
  const c = new pg.Client({
    connectionString: process.env.PLAYWRIGHT_DATABASE_URL ?? 'postgres://smartlib:smartlib@localhost:5432/smartlib_be1',
  })
  await c.connect()
  try {
    return (await c.query(q, p)).rows
  } finally {
    await c.end()
  }
}

/** Mượn một bản sách; `han` là số ngày tính từ hôm nay (giờ Việt Nam), `tra` là đã trả hay chưa. */
const muon = (ma: string, email: string, han: number, tra = false) =>
  sql(
    `WITH l AS (
       INSERT INTO loan (copy_id, user_id, policy_id, borrow_campus_id, borrowed_at, due_date, returned_at, channel)
       SELECT c.id, u.id, p.id, c.campus_id, now() - interval '25 days',
              (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + $3::int, CASE WHEN $4 THEN now() END, 'COUNTER'
       FROM copy c, app_user u, loan_policy p
       WHERE c.barcode = $1 AND u.email = $2 AND p.user_group = 'STUDENT' AND p.material_type = 'BOOK' LIMIT 1
       RETURNING id, copy_id, user_id)
     , c AS (UPDATE copy SET status = CASE WHEN $4 THEN 'AVAILABLE' ELSE 'ON_LOAN' END WHERE id = (SELECT copy_id FROM l))
     SELECT id, user_id FROM l`,
    [ma, email, han, tra],
  )

export async function chuanBi({ dongY = true } = {}) {
  const ban = `(SELECT id FROM copy WHERE barcode LIKE 'E2E4-%')`
  const dau = `(SELECT title_id FROM copy WHERE barcode LIKE 'E2E4-%')`
  await sql(`DELETE FROM fine WHERE loan_id IN (SELECT id FROM loan WHERE copy_id IN ${ban})`)
  await sql(`DELETE FROM reservation WHERE title_id IN ${dau}`)
  await sql(`DELETE FROM loan WHERE copy_id IN ${ban}`)
  for (const [ma, ten, tacGia] of SACH) {
    if ((await sql(`SELECT 1 FROM copy WHERE barcode = $1`, [ma])).length) continue
    const [t] = await sql(`INSERT INTO title (name, authors, material_type) VALUES ($1, $2, 'BOOK') RETURNING id`, [ten, tacGia])
    await sql(`INSERT INTO copy (title_id, barcode, campus_id) SELECT $1, $2, id FROM campus WHERE code = 'CS1'`, [t.id, ma])
  }

  await muon('E2E4-1', EMAIL, 6) // gia hạn được
  await muon('E2E4-2', EMAIL, -3) // quá hạn, phạt đang cộng
  await muon('E2E4-3', EMAIL, 2) // có người khác đặt trước
  await muon('E2E4-4', 'binh.tv23@truong.edu.vn', 9) // hết bản, đặt trước được
  const [daTra] = await muon('E2E4-5', EMAIL, -5, true)
  await sql(
    `INSERT INTO fine (loan_id, user_id, fine_type, amount)
       SELECT l.id, l.user_id, 'OVERDUE', CASE WHEN l.returned_at IS NULL THEN 3000 ELSE 5000 END
       FROM loan l JOIN copy c ON c.id = l.copy_id WHERE l.id = $1 OR c.barcode = 'E2E4-2'`,
    [daTra.id],
  )
  await sql(
    `INSERT INTO reservation (title_id, user_id, pickup_campus_id)
       SELECT c.title_id, u.id, c.campus_id FROM copy c, app_user u
       WHERE c.barcode = 'E2E4-3' AND u.email = 'binh.tv23@truong.edu.vn'`,
  )

  await sql(`DELETE FROM consent_record WHERE user_id = (SELECT id FROM app_user WHERE email = $1)`, [EMAIL])
  if (dongY)
    await sql(`INSERT INTO consent_record (user_id, consent_version) SELECT id, '2026-09' FROM app_user WHERE email = $1`, [EMAIL])
}
