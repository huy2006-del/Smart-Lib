import pg from 'pg'

/**
 * Trước mỗi lần chạy: xóa 2FA của nhân sự dùng trong test để bài test tự thiết lập lại từ đầu
 * (bí mật TOTP chỉ hiện một lần lúc thiết lập), và tắt các đợt sự cố còn bật từ lần chạy trước.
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
  } finally {
    await c.end()
  }
}
