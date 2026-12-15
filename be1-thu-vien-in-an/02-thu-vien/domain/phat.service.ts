import { Inject, Injectable } from '@nestjs/common';
import { BE2_CLIENT, Be2Client, Be2Error } from '../../src/chung/be2/be2.client';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';

/** Mức miễn phạt thủ thư được tự làm; lớn hơn thì quản trị (BRD 8: miễn phạt lớn cần duyệt). */
export const HAN_MUC_MIEN_PHAT_THU_THU = 20_000;

/** UC-10, SQ-11: phạt do BE 1 phát sinh, BE 2 thu tiền. */
@Injectable()
export class PhatService {
  constructor(
    private readonly db: Db,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
  ) {}

  cuaToi(u: AuthUser, status?: string) {
    return this.db.many(
      `SELECT f.*, t.name AS title_name, l.due_date, l.returned_at
       FROM fine f LEFT JOIN loan l ON l.id = f.loan_id LEFT JOIN copy c ON c.id = l.copy_id LEFT JOIN title t ON t.id = c.title_id
       WHERE f.user_id = $1 AND ($2::text IS NULL OR f.status = $2) ORDER BY f.created_at DESC`,
      [u.id, status ?? null],
    );
  }

  /**
   * Trả phạt bằng ví. Phạt trễ hạn của sách chưa trả vẫn còn tăng nên chỉ trả được khi đã trả sách.
   * Idempotency-Key sang BE 2 = fine_id nên bấm hai lần không bị trừ hai lần.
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
