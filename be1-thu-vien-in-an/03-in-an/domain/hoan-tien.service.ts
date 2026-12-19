import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { thangVN } from '../../src/chung/thoi-gian';
import { MienPhiService } from './mien-phi.service';
import { kiemTraHoanTien, THONG_DIEP_HOAN_TIEN } from './quy-tac-hoan-tien';

const SU_KIEN_LOI = ['JAM', 'OUT_OF_TONER', 'ERROR'];

/**
 * SQ-07 Hoàn tiền in lỗi. Luồng: thủ thư đề xuất trên web → BE 2 (hỗ trợ, phê duyệt) gọi BE 1 kiểm tra và ghi nhận
 * → BE 1 trả số tiền và mã thanh toán gốc → BE 2 chuyển tiền thật. BE 1 giữ quy tắc vì nắm dữ liệu lệnh và log máy in.
 */
@Injectable()
export class HoanTienService {
  constructor(
    private readonly db: Db,
    private readonly mienPhi: MienPhiService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  private async duLieu(jobId: string, amount: number | undefined, requestedBy: string, approvedBy?: string, q = this.db.pool) {
    const j = await this.db.one('SELECT * FROM print_job WHERE id = $1', [jobId], q);
    if (!j) throw khongTimThay('lệnh in');
    const events = await this.db.many('SELECT event_type, sheets, detail, occurred_at, printer_id FROM print_event WHERE job_id = $1 ORDER BY occurred_at', [jobId], q);
    const daHoan = !!(await this.db.one('SELECT 1 FROM print_refund WHERE job_id = $1', [jobId], q));
    const coLogLoi = j.status === 'PARTIAL' || events.some((e) => SU_KIEN_LOI.includes(e.event_type));
    const thongKe = j.user_id
      ? await this.db.one<{ n: number; total: number }>(
          `SELECT count(*) AS n, coalesce(sum(amount),0) AS total FROM print_refund WHERE user_id = $1 AND created_at > now() - interval '30 days'`,
          [j.user_id],
          q,
        )
      : { n: 0, total: 0 };
    const laQuanTri = approvedBy
      ? !!(await this.db.one(`SELECT 1 FROM staff_account WHERE user_id = $1 AND role = 'ADMIN'`, [approvedBy], q))
      : false;
    const soTien = amount ?? Number(j.amount_captured);
    const kq = kiemTraHoanTien({
      jobStatus: j.status, jobUserId: j.user_id, amountCaptured: Number(j.amount_captured), daHoan, coLogLoi,
      soTienDeNghi: soTien, nguoiDeNghi: requestedBy, nguoiDuyetLaQuanTri: laQuanTri,
      soLanHoan30Ngay: thongKe!.n, tongHoan30Ngay: thongKe!.total,
      hanMucSoLan: this.cfg.rules.refundMaxCountPerReader30d, hanMucSoTien: this.cfg.rules.refundMaxAmountPerReader30d,
    });
    return { j, events, coLogLoi, soTien, kq, thongKe: thongKe! };
  }

  /** Xem trước: lệnh có hoàn được không, cần ai duyệt, kèm log lỗi để thủ thư đối chiếu */
  async kiemTra(jobId: string, requestedBy: string, amount?: number) {
    const d = await this.duLieu(jobId, amount, requestedBy);
    return {
      job_id: jobId, max_amount: Number(d.j.amount_captured), amount: d.soTien, free_sheets: d.j.free_refunded ? 0 : d.j.free_sheets_used,
      has_error_log: d.coLogLoi, events: d.events,
      reader_30d: { count: d.thongKe.n, total: d.thongKe.total, limit_count: this.cfg.rules.refundMaxCountPerReader30d, limit_amount: this.cfg.rules.refundMaxAmountPerReader30d },
      allowed_for_librarian: d.kq.reasons.length === 0,
      requires_admin: d.kq.can_admin,
      reasons: d.kq.reasons,
    };
  }

  /**
   * Ghi nhận hoàn tiền (một lần mỗi lệnh), hoàn luôn tờ miễn phí đã trừ.
   * Trả mã thanh toán gốc để BE 2 hoàn đúng nguồn (PER_JOB) hoặc vào ví (WALLET).
   */
  async ghiNhan(jobId: string, d: { amount?: number; reason: string; requested_by: string; approved_by?: string }) {
    return this.db.tx(async (c) => {
      await c.query('SELECT 1 FROM print_job WHERE id = $1 FOR UPDATE', [jobId]);
      const x = await this.duLieu(jobId, d.amount, d.requested_by, d.approved_by, c as any);
      if (!x.kq.ok) {
        const code = x.kq.reasons[0];
        throw new AppError(code === 'REFUND_ALREADY_DONE' ? 409 : code === 'SELF_REFUND' ? 403 : 422, code, THONG_DIEP_HOAN_TIEN[code], { reasons: x.kq.reasons });
      }
      const j = x.j;
      let freeSheets = 0;
      if (!j.free_refunded && j.free_sheets_used > 0 && j.user_id) {
        // Hoàn vào tháng hiện tại nếu tháng của lệnh đã qua (tờ miễn phí không cộng dồn)
        const thang = thangVN();
        const user = await this.db.one('SELECT user_group FROM app_user WHERE id = $1', [j.user_id], c);
        await this.mienPhi.boDem(j.user_id, user.user_group, thang, c);
        if (j.quota_month === thang) {
          await c.query('UPDATE free_quota SET used = GREATEST(used - $3, 0) WHERE user_id = $1 AND year_month = $2', [j.user_id, thang, j.free_sheets_used]);
        } else {
          await c.query('UPDATE free_quota SET granted = granted + $3 WHERE user_id = $1 AND year_month = $2', [j.user_id, thang, j.free_sheets_used]);
        }
        await c.query('UPDATE print_job SET free_refunded = true WHERE id = $1', [j.id]);
        freeSheets = j.free_sheets_used;
      }
      const r = await this.db.one(
        `INSERT INTO print_refund (job_id, user_id, amount, free_sheets, reason, has_error_log, requested_by, approved_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [j.id, j.user_id, x.soTien, freeSheets, d.reason, x.coLogLoi, d.requested_by, d.approved_by ?? null],
        c,
      );
      return {
        refund_id: r.id, job_id: j.id, amount: Number(r.amount), free_sheets: freeSheets,
        payment_mode: j.payment_mode, payment_ref: j.payment_ref, hold_ref: j.hold_ref, user_id: j.user_id,
      };
    });
  }
}
