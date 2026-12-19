import pg from 'pg'

const MA_SACH_QUAY = '0100500201'

/**
 * Trước mỗi lần chạy: xóa 2FA của nhân sự dùng trong test để bài test tự thiết lập lại từ đầu
 * (bí mật TOTP chỉ hiện một lần lúc thiết lập), và tắt các đợt sự cố còn bật từ lần chạy trước.
 * Dọn dữ liệu của lần chạy trước để chạy lại được: trả cuốn sách dùng ở bài quầy, xóa lệnh in mẫu E2E và lần hoàn
 * tiền của nó (để hạn mức hoàn 30 ngày của bạn đọc không đầy dần), rồi tạo một lệnh in lỗi kẹt giấy mới để hoàn tiền.
 * Kết nối thẳng Postgres của cụm Docker (cổng 5432 mở ở compose.override.yml, hoặc db:5432 trong container).
 */
export default async function chuanBi() {
  const url = process.env.PLAYWRIGHT_DATABASE_URL ?? 'postgres://smartlib:smartlib@localhost:5432/smartlib_be1'
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  try {
    await c.query(
      `DELETE FROM staff_mfa WHERE user_id IN (SELECT id FROM app_user WHERE email = ANY($1))`,
      [['thuthu.cs1@truong.edu.vn', 'quantri@truong.edu.vn']],
    )
    await c.query(`UPDATE incident_mode SET ended_at = now() WHERE ended_at IS NULL`)

    // Bài quầy: Trần Văn Bình (23510001) mượn rồi trả cuốn Kinh tế vĩ mô
    await c.query(
      `UPDATE loan SET returned_at = now() WHERE returned_at IS NULL
         AND copy_id = (SELECT id FROM copy WHERE barcode = $1)`,
      [MA_SACH_QUAY],
    )
    await c.query(`UPDATE copy SET status = 'AVAILABLE' WHERE barcode = $1`, [MA_SACH_QUAY])
    await c.query(
      `INSERT INTO consent_record (user_id, consent_version)
         SELECT id, '2026-09' FROM app_user WHERE student_code = '23510001' ON CONFLICT DO NOTHING`,
    )
    await c.query(`UPDATE app_user SET status = 'ACTIVE' WHERE student_code = '23510001'`)

    // Bài hoàn tiền: xóa lệnh mẫu cũ, tạo lệnh in lỗi (kẹt giấy) mới ở CS1 cho Nguyễn Minh Anh
    const cu = `SELECT id FROM print_job WHERE code LIKE 'E2E%'`
    await c.query(`DELETE FROM print_refund WHERE job_id IN (${cu})`)
    await c.query(`DELETE FROM print_event WHERE job_id IN (${cu})`)
    const tep = await c.query(`DELETE FROM print_job WHERE code LIKE 'E2E%' RETURNING file_id, quote_id`)
    for (const r of tep.rows) {
      await c.query(`DELETE FROM print_quote WHERE id = $1`, [r.quote_id])
      await c.query(`DELETE FROM print_file WHERE id = $1`, [r.file_id])
    }
    const ma = `E2E${Date.now().toString(36).slice(-6).toUpperCase()}`
    const {
      rows: [u],
    } = await c.query(
      `SELECT u.id AS user_id, cp.id AS campus_id FROM app_user u, campus cp
        WHERE u.student_code = '22510423' AND cp.code = 'CS1'`,
    )
    const {
      rows: [f],
    } = await c.query(
      `INSERT INTO print_file (owner_id, storage_key, original_name, content_type, size_bytes, status, page_count,
         scan_status, delete_after)
       VALUES ($1, 'e2e/mau.pdf', 'mau.pdf', 'application/pdf', 1000, 'READY', 4, 'CLEAN', now() + interval '1 day')
       RETURNING id`,
      [u.user_id],
    )
    const {
      rows: [q],
    } = await c.query(
      `INSERT INTO print_quote (user_id, file_id, campus_id, copies, paper_size, color, duplex, pages_selected,
         sheets_planned, free_sheets, paid_sheets, unit_price, total, expires_at, used_at)
       VALUES ($1, $2, $3, 1, 'A4', 'BW', false, 4, 4, 0, 4, 500, 2000, now() + interval '1 hour', now()) RETURNING id`,
      [u.user_id, f.id, u.campus_id],
    )
    const {
      rows: [j],
    } = await c.query(
      `INSERT INTO print_job (code, user_id, file_id, quote_id, campus_id, printer_id, printer_name, copies, paper_size,
         color, duplex, sheets_planned, sheets_printed, unit_price, amount_captured, amount_paid, payment_mode,
         payment_ref, status, status_reason, released_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, 'CS1-T1-01', 'Máy tầng 1', 1, 'A4', 'BW', false, 4, 2, 500, 1000, 2000, 'PER_JOB',
         $6, 'PARTIAL', 'Kẹt giấy tờ thứ 3', now() - interval '5 minutes', now())
       RETURNING id`,
      [ma, u.user_id, f.id, q.id, u.campus_id, `pay-${ma}`],
    )
    await c.query(
      `INSERT INTO print_event (event_id, job_id, printer_id, event_type, sheets, detail, occurred_at)
       VALUES ($1, $2, 'CS1-T1-01', 'JAM', 2, 'Kẹt giấy khay 1', now())`,
      [`ev-${ma}`, j.id],
    )
    // Biến môi trường đặt trong globalSetup được các bài test đọc lại
    process.env.E2E_MA_LENH_IN = ma
  } finally {
    await c.end()
  }
}
