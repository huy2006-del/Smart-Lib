import { Injectable } from '@nestjs/common';
import { Db } from '../../src/chung/db';
import { khongCoQuyen } from '../../src/chung/loi';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';

/** Báo cáo thư viện (BRD 11, phần BE 1). Doanh thu và đối soát tiền thuộc BE 2. */
@Injectable()
export class BaoCaoService {
  constructor(private readonly db: Db) {}

  async thuVien(staff: AuthUser, tu: string, den: string, campusId?: string) {
    if (campusId ? !coQuyenCoSo(staff, campusId) : staff.role !== 'ADMIN') throw khongCoQuyen('Thủ thư chỉ xem báo cáo cơ sở mình');
    const p = [tu, den, campusId ?? null];
    const tong = await this.db.one(
      `SELECT
         count(*) FILTER (WHERE (borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2) AS loans,
         count(*) FILTER (WHERE (returned_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2) AS returns,
         count(*) FILTER (WHERE channel = 'APP_SELF' AND (borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2) AS app_loans,
         count(*) FILTER (WHERE returned_at IS NULL AND due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue_now
       FROM loan WHERE ($3::uuid IS NULL OR borrow_campus_id = $3)`,
      p,
    );
    const theoNgay = await this.db.many(
      `SELECT (borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS date, count(*) AS loans
       FROM loan WHERE (borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR borrow_campus_id = $3)
       GROUP BY 1 ORDER BY 1`,
      p,
    );
    const top = await this.db.many(
      `SELECT t.id, t.name, count(*) AS loans FROM loan l JOIN copy c ON c.id = l.copy_id JOIN title t ON t.id = c.title_id
       WHERE (l.borrowed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR l.borrow_campus_id = $3)
       GROUP BY t.id ORDER BY loans DESC LIMIT 10`,
      p,
    );
    const phat = await this.db.one(
      `SELECT coalesce(sum(amount) FILTER (WHERE f.status = 'UNPAID'),0) AS unpaid,
              coalesce(sum(amount) FILTER (WHERE f.status = 'PAID'),0) AS paid,
              coalesce(sum(amount) FILTER (WHERE f.status = 'WAIVED'),0) AS waived
       FROM fine f LEFT JOIN loan l ON l.id = f.loan_id
       WHERE (f.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR l.borrow_campus_id = $3)`,
      p,
    );
    const appRate = tong.loans ? Math.round((tong.app_loans / tong.loans) * 1000) / 10 : 0;
    return { from: tu, to: den, campus_id: campusId ?? null, ...tong, app_loan_rate_pct: appRate, daily: theoNgay, top_titles: top, fines: phat };
  }
}
