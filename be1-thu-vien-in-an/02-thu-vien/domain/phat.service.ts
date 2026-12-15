import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BE2_CLIENT, Be2Client, Be2Error } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { THU_VIEN_NGOAI, ThuVienNgoai } from '../data/tich-hop/thu-vien-ngoai';
import { MuonTraService } from './muon-tra.service';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';

/** Mức miễn phạt thủ thư được tự làm; lớn hơn thì quản trị (BRD 8: miễn phạt lớn cần duyệt). */
export const HAN_MUC_MIEN_PHAT_THU_THU = 20_000;

/**
 * UC-10, SQ-11: phạt do BE 1 phát sinh (hoặc phần mềm thư viện khi tích hợp), BE 2 thu tiền.
 * Tích hợp: phí lấy từ phần mềm thư viện thành một khoản ILS_BALANCE; thu qua app xong thì báo lại (SIP2 Fee Paid).
 */
@Injectable()
export class PhatService {
  private readonly log = new Logger('Phat');

  constructor(
    private readonly db: Db,
    private readonly muonTra: MuonTraService,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    @Inject(THU_VIEN_NGOAI) private readonly ils: ThuVienNgoai,
  ) {}

  /** Đồng bộ số phí còn nợ từ phần mềm thư viện (lỗi thì giữ số cũ, không chặn app) */
  async dongBoPhi(userId: string) {
    if (this.ils.mode === 'NONE') return;
    try {
      const patron = await this.muonTra.maBanDocNgoai(userId);
      const info = await this.ils.banDoc(patron);
      await this.db.tx(async (c) => {
        const cur = await this.db.one(`SELECT * FROM fine WHERE user_id = $1 AND fine_type = 'ILS_BALANCE' AND status = 'UNPAID' FOR UPDATE`, [userId], c);
        if (cur?.payment_ref) return; // đang chờ thanh toán, không đổi số tiền giữa chừng
        if (info.feeAmount > 0 && cur) {
          await c.query('UPDATE fine SET amount = $2, updated_at = now() WHERE id = $1', [cur.id, info.feeAmount]);
        } else if (info.feeAmount > 0) {
          await c.query(
            `INSERT INTO fine (user_id, fine_type, amount, note, ils_sync) VALUES ($1, 'ILS_BALANCE', $2, 'Phí phạt theo phần mềm thư viện', 'NONE')`,
            [userId, info.feeAmount],
          );
        } else if (cur) {
          await c.query(`UPDATE fine SET status = 'PAID', note = 'Đã thanh toán tại quầy (theo phần mềm thư viện)', updated_at = now() WHERE id = $1`, [cur.id]);
        }
      });
    } catch (e) {
      this.log.warn(`Không đồng bộ được phí của ${userId}: ${(e as Error).message}`);
    }
  }

  async cuaToi(u: AuthUser, status?: string) {
    await this.dongBoPhi(u.id);
    return this.db.many(
      `SELECT f.*, t.name AS title_name, l.due_date, l.returned_at
       FROM fine f LEFT JOIN loan l ON l.id = f.loan_id LEFT JOIN copy c ON c.id = l.copy_id LEFT JOIN title t ON t.id = c.title_id
       WHERE f.user_id = $1 AND ($2::text IS NULL OR f.status = $2) ORDER BY f.created_at DESC`,
      [u.id, status ?? null],
    );
  }

  /**
   * Trả phạt. PER_JOB: tạo giao dịch MoMo/VietQR, BE 2 báo kết quả về /internal/payments/fines/:id/succeeded.
   * WALLET: trừ ví ngay. Phạt trễ hạn của sách chưa trả vẫn còn tăng nên chỉ trả được khi đã trả sách.
   * Idempotency-Key sang BE 2 theo fine_id và số tiền nên bấm hai lần không bị thu hai lần.
   */
  async tra(u: AuthUser, fineId: string) {
    const f = await this.db.one(
      `SELECT f.*, l.returned_at FROM fine f LEFT JOIN loan l ON l.id = f.loan_id WHERE f.id = $1`,
      [fineId],
    );
    if (!f || f.user_id !== u.id) throw khongTimThay('khoản phạt');
    if (f.status === 'PAID') return f;
    if (f.status !== 'UNPAID') throw new AppError(409, 'FINE_CLOSED', 'Khoản phạt đã được miễn');
    if (f.fine_type === 'OVERDUE' && f.loan_id && !f.returned_at) {
      throw new AppError(409, 'FINE_STILL_ACCRUING', 'Vui lòng trả sách trước, tiền phạt đang được cộng theo ngày');
    }
    if (this.cfg.payment.mode === 'PER_JOB') {
      try {
        const p = await this.be2.taoThanhToan({
          userId: u.id, refType: 'FINE', refId: fineId, amount: f.amount, description: 'Smart-Lib trả phạt thư viện',
          idempotencyKey: `fine:${fineId}:${f.amount}`,
        });
        await this.db.exec(`UPDATE fine SET payment_ref = $2, updated_at = now() WHERE id = $1`, [fineId, p.paymentRef]);
        return { ...f, payment_ref: p.paymentRef, payment: { payment_ref: p.paymentRef, pay_url: p.payUrl, qr_content: p.qrContent, expires_at: p.expiresAt } };
      } catch (e) {
        throw new AppError(503, 'PAYMENT_UNAVAILABLE', 'Cổng thanh toán đang bận, thử lại sau');
      }
    }
    let paymentRef: string;
    try {
      ({ paymentRef } = await this.be2.thuPhat({ userId: u.id, fineId, amount: f.amount, idempotencyKey: `fine:${fineId}:${f.amount}` }));
    } catch (e) {
      if (e instanceof Be2Error) throw new AppError(e.status === 402 ? 402 : 502, e.code, e.status === 402 ? 'Số dư ví không đủ, vui lòng nạp thêm' : 'Ví đang bận, thử lại sau');
      throw e;
    }
    return this.db.one(
      `UPDATE fine SET status = 'PAID', payment_ref = $2, updated_at = now() WHERE id = $1 AND status = 'UNPAID' RETURNING *`,
      [fineId, paymentRef],
    ).then((r) => r ?? this.db.one('SELECT * FROM fine WHERE id = $1', [fineId]));
  }

  /** BE 2 báo đã nhận tiền phạt (PER_JOB). Idempotent. Tích hợp thì báo lại phần mềm thư viện. */
  async daThanhToan(fineId: string, paymentRef: string, amount: number) {
    const f = await this.db.one('SELECT * FROM fine WHERE id = $1', [fineId]);
    if (!f) throw khongTimThay('khoản phạt');
    if (f.payment_ref !== paymentRef) throw new AppError(409, 'PAYMENT_REF_MISMATCH', 'Mã thanh toán không khớp khoản phạt');
    if (f.status === 'PAID') return f;
    if (amount !== Number(f.amount)) throw new AppError(422, 'PAYMENT_AMOUNT_MISMATCH', 'Số tiền nhận khác số tiền phạt');
    const ganIls = f.fine_type === 'ILS_BALANCE';
    const r = await this.db.one(
      `UPDATE fine SET status = 'PAID', ils_sync = $2, updated_at = now() WHERE id = $1 AND status = 'UNPAID' RETURNING *`,
      [fineId, ganIls ? 'PENDING' : 'NONE'],
    );
    if (ganIls) await this.baoPhanMemThuVien(fineId);
    return r ?? this.db.one('SELECT * FROM fine WHERE id = $1', [fineId]);
  }

  private async baoPhanMemThuVien(fineId: string) {
    const f = await this.db.one(`SELECT * FROM fine WHERE id = $1 AND ils_sync = 'PENDING'`, [fineId]);
    if (!f) return;
    try {
      const patron = await this.muonTra.maBanDocNgoai(f.user_id);
      const kq = await this.ils.ghiNhanTraPhi(patron, Number(f.amount), f.payment_ref);
      if (kq.ok) await this.db.exec(`UPDATE fine SET ils_sync = 'DONE' WHERE id = $1`, [fineId]);
      else this.log.warn(`Phần mềm thư viện từ chối ghi nhận phí ${fineId}: ${kq.message}`);
    } catch (e) {
      this.log.warn(`Chưa báo được phần mềm thư viện khoản ${fineId}, sẽ thử lại: ${(e as Error).message}`);
    }
  }

  /** Gửi lại các khoản đã thu mà chưa báo được phần mềm thư viện */
  @Cron('*/10 * * * *', { name: 'bao-phi-ils' })
  async guiLaiPhi() {
    if (!this.cfg.schedulerEnabled || this.ils.mode === 'NONE') return;
    await this.db.withJobLock('bao-phi-ils', async () => {
      for (const f of await this.db.many(`SELECT id FROM fine WHERE ils_sync = 'PENDING' LIMIT 200`)) await this.baoPhanMemThuVien(f.id);
    });
  }

  async mien(staff: AuthUser, fineId: string, lyDo: string, ip?: string) {
    const f = await this.db.one('SELECT * FROM fine WHERE id = $1', [fineId]);
    if (!f) throw khongTimThay('khoản phạt');
    if (f.status !== 'UNPAID') throw new AppError(409, 'FINE_CLOSED', 'Khoản phạt không còn ở trạng thái chưa trả');
    if (staff.role !== 'ADMIN' && f.amount > HAN_MUC_MIEN_PHAT_THU_THU) {
      throw khongCoQuyen(`Miễn phạt trên ${HAN_MUC_MIEN_PHAT_THU_THU.toLocaleString('vi-VN')}đ cần quản trị duyệt`);
    }
    const r = await this.db.one(
      `UPDATE fine SET status = 'WAIVED', note = $2, updated_at = now() WHERE id = $1 AND status = 'UNPAID' RETURNING *`,
      [fineId, lyDo],
    );
    await this.be2.ghiAudit({ actorId: staff.id, action: 'FINE_WAIVE', targetType: 'FINE', targetId: fineId, before: f, after: r, ip });
    return r;
  }

  /** Báo mất/hỏng sách: đóng lượt mượn, bản sách LOST, phát sinh phạt LOST/DAMAGED */
  async baoMat(staff: AuthUser, copyId: string, loai: 'LOST' | 'DAMAGED', soTien: number, ghiChu: string, ip?: string) {
    const r = await this.db.tx(async (c) => {
      const loan = await this.db.one('SELECT * FROM loan WHERE copy_id = $1 AND returned_at IS NULL FOR UPDATE', [copyId], c);
      if (!loan) throw new AppError(409, 'NO_OPEN_LOAN', 'Bản sách không có lượt mượn đang mở');
      await c.query('UPDATE loan SET returned_at = now() WHERE id = $1', [loan.id]);
      if (loai === 'LOST') await c.query(`UPDATE copy SET status = 'LOST' WHERE id = $1`, [copyId]);
      else await c.query(`UPDATE copy SET status = 'AVAILABLE' WHERE id = $1`, [copyId]);
      return this.db.one(
        `INSERT INTO fine (loan_id, user_id, fine_type, amount, note) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [loan.id, loan.user_id, loai, soTien, ghiChu],
        c,
      );
    });
    await this.be2.ghiAudit({ actorId: staff.id, action: `COPY_${loai}`, targetType: 'COPY', targetId: copyId, after: r, ip });
    return r;
  }
}
