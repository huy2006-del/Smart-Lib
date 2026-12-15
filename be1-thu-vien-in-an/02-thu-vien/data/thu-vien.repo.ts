import { Injectable } from '@nestjs/common';
import { Db, Queryable } from '../../src/chung/db';
import { ChinhSach } from '../domain/quy-tac-muon';

export interface CopyRow {
  id: string;
  title_id: string;
  barcode: string;
  campus_id: string;
  shelf_code: string | null;
  status: 'AVAILABLE' | 'ON_LOAN' | 'ON_HOLD' | 'LOST';
  material_type: string;
  title_name: string;
}

export interface LoanRow {
  id: string;
  copy_id: string;
  user_id: string;
  policy_id: string;
  borrow_campus_id: string;
  return_campus_id: string | null;
  borrowed_at: Date;
  due_date: string;
  returned_at: Date | null;
  renew_count: number;
  channel: string;
  client_txn_id: string | null;
}

@Injectable()
export class ThuVienRepo {
  constructor(private readonly db: Db) {}

  /** Khóa bản sách theo mã vạch (FOR UPDATE) để chống hai người mượn cùng lúc */
  khoaBanSach(q: Queryable, barcode: string) {
    return this.db.one<CopyRow>(
      `SELECT c.*, t.material_type, t.name AS title_name FROM copy c JOIN title t ON t.id = c.title_id
       WHERE c.barcode = $1 FOR UPDATE OF c`,
      [barcode],
      q,
    );
  }

  chinhSach(q: Queryable, group: string, materialType: string, ngay: string) {
    return this.db.one<ChinhSach>(
      `SELECT id, max_items, loan_days, max_renewals, renew_days, fine_per_day FROM loan_policy
       WHERE user_group = $1 AND material_type = $2 AND effective_from <= $3 AND (effective_to IS NULL OR effective_to >= $3)`,
      [group, materialType, ngay],
      q,
    );
  }

  chinhSachTheoId(q: Queryable, id: string) {
    return this.db.one<ChinhSach>('SELECT id, max_items, loan_days, max_renewals, renew_days, fine_per_day FROM loan_policy WHERE id = $1', [id], q);
  }

  /** Số sách đang mượn, số sách quá hạn, số phạt chưa trả của bạn đọc */
  async tinhTrangBanDoc(q: Queryable, userId: string, homNay: string) {
    return (await this.db.one<{ open: number; overdue: number; unpaid: number }>(
      `SELECT
        (SELECT count(*) FROM loan WHERE user_id = $1 AND returned_at IS NULL) AS open,
        (SELECT count(*) FROM loan WHERE user_id = $1 AND returned_at IS NULL AND due_date < $2) AS overdue,
        (SELECT count(*) FROM fine WHERE user_id = $1 AND status = 'UNPAID') AS unpaid`,
      [userId, homNay],
      q,
    ))!;
  }

  /** Lượt đặt trước READY đang giữ bản sách này */
  datTruocDangGiu(q: Queryable, copyId: string) {
    return this.db.one<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM reservation WHERE copy_id = $1 AND status = 'READY'`,
      [copyId],
      q,
    );
  }

  loanMoTheoBanSach(q: Queryable, copyId: string) {
    return this.db.one<LoanRow>('SELECT * FROM loan WHERE copy_id = $1 AND returned_at IS NULL FOR UPDATE', [copyId], q);
  }

  loanTheoId(q: Queryable, id: string, forUpdate = false) {
    return this.db.one<LoanRow>(`SELECT * FROM loan WHERE id = $1 ${forUpdate ? 'FOR UPDATE' : ''}`, [id], q);
  }

  async taoLoan(
    q: Queryable,
    d: { copyId: string; userId: string; policyId: string; campusId: string; dueDate: string; channel: string; clientTxnId?: string | null; handledBy?: string | null; borrowedAt?: Date },
  ) {
    return (await this.db.one<LoanRow>(
      `INSERT INTO loan (copy_id, user_id, policy_id, borrow_campus_id, due_date, channel, client_txn_id, handled_by, borrowed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9, now())) RETURNING *`,
      [d.copyId, d.userId, d.policyId, d.campusId, d.dueDate, d.channel, d.clientTxnId ?? null, d.handledBy ?? null, d.borrowedAt ?? null],
      q,
    ))!;
  }

  datTrangThaiBanSach(q: Queryable, copyId: string, status: string) {
    return this.db.exec('UPDATE copy SET status = $2 WHERE id = $1', [copyId, status], q);
  }

  /** Ghi/cập nhật phạt trễ hạn (một bản ghi OVERDUE cho mỗi loan, chỉ sửa khi còn UNPAID) */
  ghiPhatTre(q: Queryable, loanId: string, userId: string, amount: number) {
    return this.db.exec(
      `INSERT INTO fine (loan_id, user_id, fine_type, amount) VALUES ($1, $2, 'OVERDUE', $3)
       ON CONFLICT (loan_id) WHERE fine_type = 'OVERDUE'
       DO UPDATE SET amount = EXCLUDED.amount, updated_at = now() WHERE fine.status = 'UNPAID' AND fine.amount <> EXCLUDED.amount`,
      [loanId, userId, amount],
      q,
    );
  }

  loanCuaToi(userId: string, chiDangMuon: boolean, dueWithinDays?: number) {
    return this.db.many(
      `SELECT l.id, l.due_date, l.borrowed_at, l.returned_at, l.renew_count, l.channel,
              c.barcode, c.campus_id, t.id AS title_id, t.name AS title_name, t.authors,
              p.max_renewals, (l.returned_at IS NULL AND l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue
       FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id JOIN loan_policy p ON p.id = l.policy_id
       WHERE l.user_id = $1
         AND ($2::boolean = false OR l.returned_at IS NULL)
         AND ($3::int IS NULL OR (l.returned_at IS NULL AND l.due_date <= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + $3::int))
       ORDER BY l.returned_at NULLS FIRST, l.due_date`,
      [userId, chiDangMuon, dueWithinDays ?? null],
    );
  }
}
