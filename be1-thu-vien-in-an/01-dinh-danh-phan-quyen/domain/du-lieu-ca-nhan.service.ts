import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';

/**
 * Quyền của chủ thể dữ liệu và thời hạn lưu (BRD v1.1 mục 10.2; Luật BVDLCN 91/2025, NĐ 356/2025).
 *
 * Nguyên tắc dung hòa "sổ cái/audit chỉ ghi thêm" với quyền xóa:
 *  - Không xóa dòng giao dịch, mà ẩn danh hóa: cắt liên kết tới người (user_id = NULL) hoặc xóa thông tin định danh
 *    trên hồ sơ (tên, email, mã số, thẻ). Sổ cái tiền và audit log ở BE 2 chỉ còn mã người dùng không truy ngược được.
 *  - Chứng từ kế toán (thanh toán, hoàn tiền) giữ đủ thời hạn luật kế toán ở BE 2; BE 1 không giữ số tiền gắn với tên người.
 *  - Không xóa khi còn nghĩa vụ: sách đang mượn, phạt chưa trả, lệnh in đang chờ.
 */
@Injectable()
export class DuLieuCaNhanService {
  private readonly log = new Logger('DuLieuCaNhan');

  constructor(
    private readonly db: Db,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Xuất toàn bộ dữ liệu cá nhân BE 1 đang giữ về một người (không gồm nội dung file in) */
  async xuat(u: AuthUser) {
    const q = (sql: string) => this.db.many(sql, [u.id]);
    const data = {
      generated_at: new Date(),
      profile: await this.db.one(
        'SELECT id, student_code, email, full_name, user_group, status, home_campus_id, created_at, last_synced_at FROM app_user WHERE id = $1',
        [u.id],
      ),
      cards: await q('SELECT card_type, card_value, active, created_at FROM card_mapping WHERE user_id = $1'),
      consents: await q('SELECT consent_version, accepted_at, withdrawn_at FROM consent_record WHERE user_id = $1 ORDER BY accepted_at'),
      loans: await q(
        `SELECT l.borrowed_at, l.due_date, l.returned_at, l.renew_count, l.channel, t.name AS title, c.barcode
         FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id WHERE l.user_id = $1 ORDER BY l.borrowed_at DESC`,
      ),
      reservations: await q('SELECT r.status, r.created_at, t.name AS title FROM reservation r JOIN title t ON t.id = r.title_id WHERE r.user_id = $1'),
      fines: await q('SELECT fine_type, amount, status, created_at FROM fine WHERE user_id = $1 ORDER BY created_at DESC'),
      print_jobs: await q(
        `SELECT code, status, sheets_planned, sheets_printed, amount_captured, amount_refunded, created_at FROM print_job WHERE user_id = $1 ORDER BY created_at DESC`,
      ),
      data_requests: await q('SELECT kind, status, created_at, processed_at FROM data_request WHERE user_id = $1 ORDER BY created_at DESC'),
      retention: this.cfg.retention,
    };
    await this.db.exec(`INSERT INTO data_request (user_id, kind, status, processed_at) VALUES ($1, 'EXPORT', 'DONE', now())`, [u.id]);
    return data;
  }

  /** Rút đồng ý: không mượn, không in được nữa cho tới khi đồng ý lại. Dữ liệu cũ xử lý theo thời hạn lưu. */
  async rutDongY(u: AuthUser) {
    const n = await this.db.exec(
      'UPDATE consent_record SET withdrawn_at = now() WHERE user_id = $1 AND consent_version = $2 AND withdrawn_at IS NULL',
      [u.id, this.cfg.auth.consentVersion],
    );
    if (!n) throw new AppError(409, 'NO_ACTIVE_CONSENT', 'Bạn chưa đồng ý hoặc đã rút đồng ý trước đó');
    await this.db.exec(`INSERT INTO data_request (user_id, kind, status, processed_at) VALUES ($1, 'WITHDRAW_CONSENT', 'DONE', now())`, [u.id]);
    return { withdrawn: true, can_borrow: false, can_print: false };
  }

  async taoYeuCau(u: AuthUser, kind: 'DELETE', reason?: string) {
    const dang = await this.db.one(`SELECT id FROM data_request WHERE user_id = $1 AND kind = $2 AND status = 'PENDING'`, [u.id, kind]);
    if (dang) throw new AppError(409, 'REQUEST_PENDING', 'Bạn đã có yêu cầu đang chờ xử lý');
    return this.db.one(`INSERT INTO data_request (user_id, kind, reason) VALUES ($1,$2,$3) RETURNING *`, [u.id, kind, reason ?? null]);
  }

  cuaToi(u: AuthUser) {
    return this.db.many('SELECT id, kind, status, reason, note, created_at, processed_at FROM data_request WHERE user_id = $1 ORDER BY created_at DESC', [u.id]);
  }

  dsChoXuLy() {
    return this.db.many(
      `SELECT r.*, u.student_code, u.full_name FROM data_request r JOIN app_user u ON u.id = r.user_id
       WHERE r.status = 'PENDING' ORDER BY r.created_at`,
    );
  }

  /** Nghĩa vụ còn mở khiến chưa xóa được */
  async nghiaVu(userId: string) {
    return this.db.one<{ loans: number; fines: number; jobs: number }>(
      `SELECT (SELECT count(*) FROM loan WHERE user_id = $1 AND returned_at IS NULL) AS loans,
              (SELECT count(*) FROM fine WHERE user_id = $1 AND status = 'UNPAID') AS fines,
              (SELECT count(*) FROM print_job WHERE user_id = $1 AND status IN ('AWAITING_PAYMENT','PENDING_HOLD','HELD','RELEASED','PRINTING')) AS jobs`,
      [userId],
    );
  }

  async xuLy(admin: AuthUser, id: string, approve: boolean, note?: string, ip?: string) {
    const r = await this.db.one('SELECT * FROM data_request WHERE id = $1', [id]);
    if (!r) throw khongTimThay('yêu cầu');
    if (r.status !== 'PENDING') throw new AppError(409, 'REQUEST_CLOSED', 'Yêu cầu đã xử lý');
    if (approve && r.kind === 'DELETE') {
      const nv = (await this.nghiaVu(r.user_id))!;
      if (nv.loans || nv.fines || nv.jobs) {
        throw new AppError(409, 'HAS_OBLIGATIONS', 'Bạn đọc còn sách đang mượn, phạt chưa trả hoặc lệnh in đang chờ', { ...nv });
      }
      await this.anDanh(r.user_id);
    }
    const out = await this.db.one(
      `UPDATE data_request SET status = $2, note = $3, processed_by = $4, processed_at = now() WHERE id = $1 RETURNING *`,
      [id, approve ? 'DONE' : 'REJECTED', note ?? null, admin.id],
    );
    await this.be2.ghiAudit({ actorId: admin.id, action: approve ? 'DATA_REQUEST_APPROVE' : 'DATA_REQUEST_REJECT', targetType: 'DATA_REQUEST', targetId: id, ip });
    return out;
  }

  /**
   * Ẩn danh hóa một tài khoản: xóa thông tin định danh, giữ dòng giao dịch cho thống kê.
   * Email thay bằng giá trị không truy ngược (bắt buộc duy nhất), thẻ và QR bị xóa.
   */
  async anDanh(userId: string) {
    await this.db.tx(async (c) => {
      await c.query('DELETE FROM card_mapping WHERE user_id = $1', [userId]);
      await c.query('DELETE FROM qr_token WHERE user_id = $1', [userId]);
      await c.query('DELETE FROM notification_log WHERE user_id = $1', [userId]);
      await c.query('DELETE FROM staff_mfa WHERE user_id = $1', [userId]);
      await c.query(`UPDATE reservation SET status = 'CANCELLED' WHERE user_id = $1 AND status IN ('WAITING','READY')`, [userId]);
      await c.query(`UPDATE loan SET user_group = COALESCE(user_group, (SELECT user_group FROM app_user WHERE id = $1)) WHERE user_id = $1`, [userId]);
      await c.query(
        `UPDATE app_user SET email = 'an-danh+' || id || '@an-danh.invalid', full_name = 'Đã ẩn danh', student_code = NULL,
           google_subject = NULL, status = 'ANONYMIZED', anonymized_at = now() WHERE id = $1`,
        [userId],
      );
    });
  }

  /**
   * Chạy hằng đêm (02:30 giờ VN): áp thời hạn lưu.
   *  - Lịch sử mượn đã trả quá RETENTION_LOAN_HISTORY_MONTHS: cắt liên kết người mượn, giữ nhóm để thống kê.
   *  - Lệnh in kết thúc quá RETENTION_PRINT_JOB_MONTHS: cắt liên kết người in (file đã xóa ngay sau khi in).
   *  - Nhật ký thông báo quá RETENTION_NOTIFICATION_DAYS, QR và Idempotency-Key cũ: xóa.
   *  - Tài khoản tốt nghiệp/bị khóa quá RETENTION_INACTIVE_ACCOUNT_MONTHS và không còn nghĩa vụ: ẩn danh hóa.
   */
  @Cron('30 2 * * *', { name: 'thoi-han-luu', timeZone: 'Asia/Ho_Chi_Minh' })
  async chayDinhKy() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('thoi-han-luu', async () => {
      await this.apThoiHanLuu();
    });
  }

  async apThoiHanLuu() {
    const r = this.cfg.retention;
    const loans = await this.db.exec(
      `UPDATE loan l SET user_group = COALESCE(l.user_group, u.user_group), user_id = NULL FROM app_user u
       WHERE u.id = l.user_id AND l.returned_at IS NOT NULL AND l.returned_at < now() - make_interval(months => $1)
         AND NOT EXISTS (SELECT 1 FROM fine f WHERE f.loan_id = l.id AND f.status = 'UNPAID')`,
      [r.loanHistoryMonths],
    );
    const jobs = await this.db.exec(
      `UPDATE print_job SET user_id = NULL WHERE user_id IS NOT NULL AND finished_at < now() - make_interval(months => $1) AND settlement <> 'PENDING'`,
      [r.printJobMonths],
    );
    await this.db.exec(`UPDATE print_quote SET user_id = NULL WHERE user_id IS NOT NULL AND created_at < now() - make_interval(months => $1)`, [r.printJobMonths]);
    await this.db.exec(`UPDATE print_file SET owner_id = NULL WHERE owner_id IS NOT NULL AND deleted_at < now() - make_interval(months => $1)`, [r.printJobMonths]);
    await this.db.exec(`UPDATE incident_print SET user_id = NULL WHERE user_id IS NOT NULL AND occurred_at < now() - make_interval(months => $1)`, [r.printJobMonths]);
    const notis = await this.db.exec(`DELETE FROM notification_log WHERE sent_at < now() - make_interval(days => $1)`, [r.notificationDays]);
    await this.db.exec(`DELETE FROM qr_token WHERE expires_at < now() - interval '1 day'`);
    await this.db.exec(`DELETE FROM idempotency_record WHERE created_at < now() - interval '7 days'`);

    const hetHan = await this.db.many<{ id: string }>(
      `SELECT id FROM app_user WHERE status IN ('GRADUATED','LOCKED') AND inactive_since < now() - make_interval(months => $1)`,
      [r.inactiveAccountMonths],
    );
    let accounts = 0;
    for (const u of hetHan) {
      const nv = (await this.nghiaVu(u.id))!;
      if (nv.loans || nv.fines || nv.jobs) continue;
      await this.anDanh(u.id);
      accounts++;
    }
    const kq = { loans_detached: loans, print_jobs_detached: jobs, notifications_deleted: notis, accounts_anonymized: accounts };
    if (loans || jobs || accounts) this.log.log(`Áp thời hạn lưu: ${JSON.stringify(kq)}`);
    return kq;
  }
}
