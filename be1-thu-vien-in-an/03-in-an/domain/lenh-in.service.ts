import { Inject, Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';
import { BE2_CLIENT, Be2Client, Be2Error } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { KHO_FILE, KhoFile } from '../../src/chung/luu-tru/kho-file';
import { thangVN } from '../../src/chung/thoi-gian';
import { DichVuThongBao } from '../../src/chung/thong-bao';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { SuCoRepo } from '../../04-may-in-su-co/data/su-co.repo';
import { MienPhiService } from './mien-phi.service';
import { chiaMienPhi, demTrangChon, sinhMaLenh, tinhSoTo, tinhTienTru } from './tinh-to';

export interface TuyChonIn {
  file_id: string;
  campus_id: string;
  copies: number;
  paper_size: 'A4' | 'A3';
  color: 'BW' | 'COLOR';
  duplex: boolean;
  page_range?: string;
}

export interface SuKienIn {
  event_id: string;
  job_id: string;
  printer_id?: string;
  event_type: 'RELEASED' | 'PROGRESS' | 'JAM' | 'OUT_OF_TONER' | 'ERROR' | 'DONE';
  sheets: number;
  detail?: string;
  occurred_at: string;
}

const TRANG_THAI_KET_THUC_LOI = ['JAM', 'OUT_OF_TONER', 'ERROR'];

/**
 * Lệnh in giữ lệnh (BRD 5.1, 5.3; SQ-03, SQ-04, SQ-06).
 * Hai cách thu tiền (PAYMENT_MODE):
 *  - PER_JOB (mặc định v1.1): trả từng lệnh qua MoMo/VietQR trước khi in. In thiếu hoặc hủy thì hoàn phần chênh về đúng nguồn.
 *  - WALLET: ví nội bộ giữ tiền khi gửi lệnh, trừ theo số tờ thực in (khi có giấy phép NHNN).
 * Nguyên tắc: đổi trạng thái trong DB trước (transaction), gọi tiền sang BE 2 sau với Idempotency-Key theo job_id.
 * Gọi BE 2 lỗi thì đánh dấu settlement = PENDING và job định kỳ gọi lại, không bao giờ trừ hoặc hoàn hai lần.
 */
@Injectable()
export class LenhInService {
  private readonly log = new Logger('LenhIn');

  constructor(
    private readonly db: Db,
    private readonly mienPhi: MienPhiService,
    private readonly suCo: SuCoRepo,
    private readonly thongBao: DichVuThongBao,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(KHO_FILE) private readonly kho: KhoFile,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ===================== UC-12: xem trước và xem giá =====================

  async baoGia(u: AuthUser, t: TuyChonIn) {
    const user = await this.db.one('SELECT id, user_group, status FROM app_user WHERE id = $1', [u.id]);
    if (!user || user.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không được phép in');
    const f = await this.db.one('SELECT * FROM print_file WHERE id = $1', [t.file_id]);
    if (!f || f.owner_id !== u.id || f.deleted_at) throw khongTimThay('file');
    if (f.status !== 'READY') throw new AppError(409, 'FILE_NOT_READY', 'File chưa xử lý xong');
    const campus = await this.db.one('SELECT id FROM campus WHERE id = $1', [t.campus_id]);
    if (!campus) throw khongTimThay('cơ sở');

    let soTrang: number;
    try {
      soTrang = demTrangChon(t.page_range, f.page_count);
    } catch (e) {
      throw new AppError(422, 'INVALID_PAGE_RANGE', (e as Error).message);
    }
    const tongTo = tinhSoTo(soTrang, t.copies, t.duplex);
    const suCo = await this.suCo.dangBat(t.campus_id);

    let free = 0, paid = tongTo, unitPrice = 0, total = 0, snapshot: string | null = null, originalValue: number | null = null;
    let quota = null;
    if (suCo) {
      // Chế độ in miễn phí khi sự cố: không trừ tờ miễn phí tháng, có hạn mức mỗi người (BRD 9)
      const daDung = await this.suCo.daDung(suCo.id, u.id);
      if (daDung + tongTo > suCo.per_user_sheet_limit) {
        throw new AppError(422, 'INCIDENT_LIMIT_EXCEEDED', `Đang chế độ sự cố, mỗi người tối đa ${suCo.per_user_sheet_limit} tờ`, {
          limit: suCo.per_user_sheet_limit, used: daDung,
        });
      }
      paid = 0;
      try {
        const g = await this.be2.baoGia({ userId: u.id, userGroup: user.user_group, paperSize: t.paper_size, color: t.color, duplex: t.duplex, freeSheets: 0, paidSheets: tongTo });
        unitPrice = g.unitPrice;
        originalValue = g.total;
      } catch {
        originalValue = null; // BE 2 có thể đang sập, vẫn cho in
      }
    } else {
      quota = await this.mienPhi.boDem(u.id, user.user_group);
      ({ free, paid } = chiaMienPhi(tongTo, quota.remaining, this.mienPhi.tuyChonHopLe(t.paper_size, t.color)));
      try {
        const g = await this.be2.baoGia({ userId: u.id, userGroup: user.user_group, paperSize: t.paper_size, color: t.color, duplex: t.duplex, freeSheets: free, paidSheets: paid });
        unitPrice = g.unitPrice;
        total = g.total;
        snapshot = g.priceSnapshotId;
      } catch (e) {
        throw new AppError(503, 'PRICING_UNAVAILABLE', 'Chưa lấy được bảng giá, vui lòng thử lại');
      }
    }
    const q = await this.db.one(
      `INSERT INTO print_quote (user_id, file_id, campus_id, copies, paper_size, color, duplex, page_range, pages_selected, sheets_planned,
         free_sheets, paid_sheets, unit_price, total, price_snapshot_id, incident_id, original_value, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now() + make_interval(mins => $18)) RETURNING *`,
      [u.id, t.file_id, t.campus_id, t.copies, t.paper_size, t.color, t.duplex, t.page_range || null, soTrang, tongTo,
        free, paid, unitPrice, total, snapshot, suCo?.id ?? null, originalValue, this.cfg.rules.printQuoteTtlMinutes],
    );
    return {
      quote_id: q.id,
      pages_selected: soTrang,
      sheets: tongTo,
      free_sheets: free,
      paid_sheets: paid,
      unit_price: unitPrice,
      total,
      incident_mode: !!suCo,
      free_quota: quota ? { year_month: quota.year_month, granted: quota.granted, remaining: quota.remaining } : null,
      expires_at: q.expires_at,
    };
  }

  // ===================== UC-13: gửi lệnh và giữ tiền =====================

  async taoLenh(u: AuthUser, quoteId: string) {
    const job = await this.db.tx(async (c) => {
      const q = await this.db.one('SELECT * FROM print_quote WHERE id = $1 FOR UPDATE', [quoteId], c);
      if (!q || q.user_id !== u.id) throw khongTimThay('báo giá');
      if (q.used_at) throw new AppError(409, 'QUOTE_USED', 'Báo giá đã dùng, vui lòng xem giá lại');
      if (new Date(q.expires_at) < new Date()) throw new AppError(409, 'QUOTE_EXPIRED', 'Báo giá đã hết hạn, vui lòng xem giá lại');
      const f = await this.db.one('SELECT status, deleted_at FROM print_file WHERE id = $1', [q.file_id], c);
      if (!f || f.status !== 'READY' || f.deleted_at) throw new AppError(409, 'FILE_NOT_READY', 'File không còn sẵn sàng');
      const user = await this.db.one('SELECT user_group, status FROM app_user WHERE id = $1', [u.id], c);
      if (user.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không được phép in');

      const month = thangVN();
      if (q.incident_id) {
        const suCo = await this.suCo.dangBat(q.campus_id, c);
        if (!suCo || suCo.id !== q.incident_id) throw new AppError(409, 'QUOTE_STALE', 'Chế độ sự cố đã thay đổi, vui lòng xem giá lại');
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`incident:${suCo.id}:${u.id}`]);
        const daDung = await this.suCo.daDung(suCo.id, u.id, c);
        if (daDung + q.sheets_planned > suCo.per_user_sheet_limit) throw new AppError(422, 'INCIDENT_LIMIT_EXCEEDED', 'Vượt hạn mức in khi sự cố');
        await this.suCo.congDung(c, suCo.id, u.id, q.sheets_planned, 0);
      } else if (q.free_sheets > 0) {
        await this.mienPhi.boDem(u.id, user.user_group, month, c, true);
        const ok = await this.mienPhi.giu(c, u.id, month, q.free_sheets);
        if (!ok) throw new AppError(409, 'QUOTE_STALE', 'Số tờ miễn phí đã thay đổi, vui lòng xem giá lại');
      }
      await c.query('UPDATE print_quote SET used_at = now() WHERE id = $1', [q.id]);
      const coTien = q.total > 0;
      const mode = this.cfg.payment.mode;
      const status = !coTien ? 'HELD' : mode === 'PER_JOB' ? 'AWAITING_PAYMENT' : 'PENDING_HOLD';
      // Chờ trả tiền thì hết hạn sau PRINT_PAYMENT_TIMEOUT_MINUTES; đã trả/giữ tiền thì chờ in PRINT_JOB_HOLD_HOURS
      const phut = status === 'AWAITING_PAYMENT' ? this.cfg.payment.payTimeoutMinutes : this.cfg.rules.printJobHoldHours * 60;
      const j = await this.db.one(
        `INSERT INTO print_job (code, user_id, file_id, quote_id, campus_id, copies, paper_size, color, duplex, page_range, sheets_planned,
           free_sheets_held, unit_price, amount_held, price_snapshot_id, quota_month, status, incident_mode, incident_id, payment_mode, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20, now() + make_interval(mins => $21)) RETURNING *`,
        [await this.maMoi(c), u.id, q.file_id, q.id, q.campus_id, q.copies, q.paper_size, q.color, q.duplex, q.page_range, q.sheets_planned,
          q.free_sheets, q.unit_price, q.total, q.price_snapshot_id, month, status, !!q.incident_id, q.incident_id, mode, phut],
        c,
      );
      // File sống ít nhất tới khi lệnh có thể hết hạn (kể cả sau khi trả tiền)
      const hanFile = new Date(Date.now() + this.cfg.rules.printJobHoldHours * 3_600_000 + phut * 60_000);
      await c.query(`UPDATE print_file SET delete_after = GREATEST(delete_after, $2::timestamptz + interval '1 hour') WHERE id = $1`, [q.file_id, hanFile]);
      return j;
    });

    if (job.status === 'HELD') return this.hienThi(job);
    if (job.status === 'AWAITING_PAYMENT') return this.taoThanhToan(job);
    return this.giuTien(job);
  }

  /** PER_JOB: tạo giao dịch MoMo/VietQR cho lệnh. Lỗi thì hủy lệnh và nhả tờ miễn phí, app gửi lại sau. */
  private async taoThanhToan(job: any) {
    try {
      const p = await this.be2.taoThanhToan({
        userId: job.user_id, refType: 'PRINT_JOB', refId: job.id, amount: job.amount_held,
        description: `Smart-Lib in ${job.code}`, idempotencyKey: `${job.id}:pay`,
      });
      const r = await this.db.one(`UPDATE print_job SET payment_ref = $2 WHERE id = $1 RETURNING *`, [job.id, p.paymentRef]);
      return { ...this.hienThi(r), payment: { payment_ref: p.paymentRef, pay_url: p.payUrl, qr_content: p.qrContent, expires_at: p.expiresAt } };
    } catch (e) {
      await this.ketThucChuaIn(job.id, 'CANCELLED', 'PAYMENT_UNAVAILABLE');
      this.log.warn(`Tạo thanh toán lệnh ${job.code} lỗi: ${(e as Error).message}`);
      throw new AppError(503, 'PAYMENT_UNAVAILABLE', 'Cổng thanh toán đang bận, vui lòng gửi lại lệnh sau', { job_id: job.id });
    }
  }

  /** BE 2 báo đã nhận tiền của lệnh (IPN MoMo/ngân hàng đã kiểm chữ ký). Idempotent. */
  async daThanhToan(jobId: string, paymentRef: string, amount: number) {
    const r = await this.db.tx(async (c) => {
      const j = await this.db.one('SELECT * FROM print_job WHERE id = $1 FOR UPDATE', [jobId], c);
      if (!j) throw khongTimThay('lệnh in');
      if (j.payment_ref !== paymentRef) throw new AppError(409, 'PAYMENT_REF_MISMATCH', 'Mã thanh toán không khớp lệnh in');
      if (j.amount_paid > 0) return { job: j, duplicate: true };
      if (amount !== Number(j.amount_held)) throw new AppError(422, 'PAYMENT_AMOUNT_MISMATCH', 'Số tiền nhận khác số tiền lệnh', { expected: j.amount_held, received: amount });
      if (j.status === 'AWAITING_PAYMENT') {
        const u = await this.db.one(
          `UPDATE print_job SET status = 'HELD', amount_paid = $2, expires_at = now() + make_interval(hours => $3) WHERE id = $1 RETURNING *`,
          [j.id, amount, this.cfg.rules.printJobHoldHours],
          c,
        );
        return { job: u, duplicate: false };
      }
      // Tiền về sau khi lệnh đã hủy/hết hạn: ghi nhận rồi hoàn toàn bộ
      const u = await this.db.one(`UPDATE print_job SET amount_paid = $2, settlement = 'PENDING' WHERE id = $1 RETURNING *`, [j.id, amount], c);
      return { job: u, duplicate: false, late: true };
    });
    if ((r as any).late) await this.quyetToan(jobId);
    else if (!r.duplicate) {
      await this.thongBao.gui({ userId: r.job.user_id, kind: 'PRINT_PAID', title: `Lệnh ${r.job.code} đã thanh toán`, body: 'Đến máy in, mở app và quét mã QR trên máy để in', data: { job_id: jobId } });
    }
    return this.hienThi((await this.db.one('SELECT * FROM print_job WHERE id = $1', [jobId]))!);
  }

  /** BE 2 báo giao dịch thất bại hoặc người dùng hủy trên MoMo */
  async thanhToanLoi(jobId: string, paymentRef: string) {
    const j = await this.db.one('SELECT payment_ref FROM print_job WHERE id = $1', [jobId]);
    if (!j) throw khongTimThay('lệnh in');
    if (j.payment_ref !== paymentRef) throw new AppError(409, 'PAYMENT_REF_MISMATCH', 'Mã thanh toán không khớp lệnh in');
    await this.ketThucChuaIn(jobId, 'CANCELLED', 'PAYMENT_FAILED');
    return this.hienThi((await this.db.one('SELECT * FROM print_job WHERE id = $1', [jobId]))!);
  }

  /** Gọi BE 2 giữ tiền. Không đủ tiền → HOLD_FAILED (giữ lệnh để nạp thêm rồi giữ lại, UC-15). */
  private async giuTien(job: any, lan = 0) {
    try {
      const { holdRef } = await this.be2.giuTien({
        userId: job.user_id, refType: 'PRINT_JOB', refId: job.id, amount: job.amount_held, idempotencyKey: `${job.id}:hold:${lan}`,
      });
      const r = await this.db.one(
        `UPDATE print_job SET status = 'HELD', hold_ref = $2, status_reason = NULL WHERE id = $1 AND status IN ('PENDING_HOLD','HOLD_FAILED') RETURNING *`,
        [job.id, holdRef],
      );
      return this.hienThi(r ?? job);
    } catch (e) {
      const thieuTien = e instanceof Be2Error && e.status === 402;
      await this.db.tx(async (c) => {
        const j = await this.db.one(`SELECT * FROM print_job WHERE id = $1 FOR UPDATE`, [job.id], c);
        if (!['PENDING_HOLD', 'HOLD_FAILED'].includes(j.status)) return;
        if (j.free_sheets_held > 0) await this.mienPhi.chot(c, j.user_id, j.quota_month, j.free_sheets_held, 0);
        await c.query(
          `UPDATE print_job SET status = 'HOLD_FAILED', free_sheets_held = 0, status_reason = $2 WHERE id = $1`,
          [job.id, thieuTien ? 'INSUFFICIENT_FUNDS' : 'WALLET_UNAVAILABLE'],
        );
      });
      if (thieuTien) {
        throw new AppError(402, 'INSUFFICIENT_FUNDS', 'Số dư ví không đủ. Bạn có thể nạp thêm rồi giữ lại lệnh, hoặc nạp tại máy in', {
          job_id: job.id, code: job.code, amount_needed: job.amount_held,
        });
      }
      if (!(e instanceof Be2Error)) this.log.error(`Giữ tiền lệnh ${job.code} lỗi: ${(e as Error).message}`);
      throw new AppError(503, 'WALLET_UNAVAILABLE', 'Ví đang bận, vui lòng thử giữ lại lệnh sau', { job_id: job.id });
    }
  }

  /** Giữ lại tiền cho lệnh HOLD_FAILED sau khi nạp thêm (từ app hoặc tại máy in) */
  async thuGiuLai(jobId: string, kiemTra: (j: any) => void) {
    const job = await this.db.tx(async (c) => {
      const j = await this.db.one('SELECT * FROM print_job WHERE id = $1 FOR UPDATE', [jobId], c);
      if (!j) throw khongTimThay('lệnh in');
      kiemTra(j);
      if (j.status === 'HELD') return j;
      if (j.status !== 'HOLD_FAILED') throw new AppError(409, 'JOB_NOT_RETRYABLE', 'Lệnh không ở trạng thái chờ giữ tiền');
      if (new Date(j.expires_at) < new Date()) throw new AppError(409, 'JOB_EXPIRED', 'Lệnh đã hết hạn');
      // Tính lại tờ miễn phí còn được hưởng (có thể đã sang tháng mới)
      const user = await this.db.one('SELECT user_group FROM app_user WHERE id = $1', [j.user_id], c);
      const month = thangVN();
      const quota = await this.mienPhi.boDem(j.user_id, user.user_group, month, c, true);
      const q = await this.db.one('SELECT free_sheets FROM print_quote WHERE id = $1', [j.quote_id], c);
      const free = Math.min(q.free_sheets, quota.remaining);
      if (free > 0) await this.mienPhi.giu(c, j.user_id, month, free);
      const amount = (j.sheets_planned - free) * j.unit_price;
      const attempt = await this.db.one(
        `UPDATE print_job SET free_sheets_held = $2, amount_held = $3, quota_month = $4, settlement_attempts = settlement_attempts + 1,
           status = CASE WHEN $3::numeric = 0 THEN 'HELD' ELSE status END WHERE id = $1 RETURNING *`,
        [j.id, free, amount, month],
        c,
      );
      return attempt;
    });
    if (job.status === 'HELD') return this.hienThi(job);
    return this.giuTien(job, job.settlement_attempts);
  }

  // ===================== UC-16: theo dõi, hủy =====================

  async cuaToi(u: AuthUser, status?: string) {
    const rows = await this.db.many(
      `SELECT j.*, f.original_name FROM print_job j JOIN print_file f ON f.id = j.file_id
       WHERE j.user_id = $1 AND ($2::text IS NULL OR j.status = $2) ORDER BY j.created_at DESC LIMIT 100`,
      [u.id, status ?? null],
    );
    return rows.map((r) => this.hienThi(r));
  }

  /** Chủ lệnh thấy đủ; nhân sự thấy thông tin giao dịch, KHÔNG thấy tên/nội dung file (BRD 8) */
  async chiTiet(u: AuthUser, id: string) {
    const j = await this.db.one(`SELECT j.*, f.original_name, f.page_count FROM print_job j JOIN print_file f ON f.id = j.file_id WHERE j.id = $1 OR j.code = $2`, [isUuid(id) ? id : null, id]);
    if (!j) throw khongTimThay('lệnh in');
    const laChu = j.user_id === u.id;
    if (!laChu && !(u.role && coQuyenCoSo(u, j.campus_id))) throw khongTimThay('lệnh in');
    const events = await this.db.many('SELECT event_id, event_type, sheets, detail, occurred_at FROM print_event WHERE job_id = $1 ORDER BY occurred_at', [j.id]);
    const out: any = { ...this.hienThi(j), events };
    if (!laChu) delete out.original_name;
    return out;
  }

  async huy(u: AuthUser, id: string) {
    const j = await this.db.one('SELECT user_id FROM print_job WHERE id = $1', [id]);
    if (!j || j.user_id !== u.id) throw khongTimThay('lệnh in');
    const r = await this.ketThucChuaIn(id, 'CANCELLED', 'USER_CANCELLED');
    if (!r) throw new AppError(409, 'JOB_NOT_CANCELLABLE', 'Lệnh đã được nhả tại máy hoặc đã kết thúc, không hủy được');
    await this.quyetToan(id);
    return this.hienThi(await this.db.one('SELECT * FROM print_job WHERE id = $1', [id]));
  }

  async dsQuanTri(staff: AuthUser, f: { campus_id: string; status?: string; user_id?: string; from?: string; to?: string }) {
    if (!coQuyenCoSo(staff, f.campus_id)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    const rows = await this.db.many(
      `SELECT j.*, u.student_code, u.full_name FROM print_job j JOIN app_user u ON u.id = j.user_id
       WHERE j.campus_id = $1 AND ($2::text IS NULL OR j.status = $2) AND ($3::uuid IS NULL OR j.user_id = $3)
         AND ($4::date IS NULL OR j.created_at >= $4::date) AND ($5::date IS NULL OR j.created_at < $5::date + 1)
       ORDER BY j.created_at DESC LIMIT 500`,
      [f.campus_id, f.status ?? null, f.user_id ?? null, f.from ?? null, f.to ?? null],
    );
    return rows.map((r) => ({ ...this.hienThi(r), student_code: r.student_code, full_name: r.full_name }));
  }

  // ===================== SQ-04: sự kiện in từ agent (qua BE 2) =====================

  /** Ghi sự kiện in từ agent (BE 2 chuyển về); chống trùng theo event_id; DONE/JAM... thì chốt lệnh và quyết toán */
  async ghiSuKien(events: SuKienIn[]) {
    const results: { event_id: string; accepted: boolean; reason?: string }[] = [];
    const canQuyetToan = new Set<string>();
    for (const ev of [...events].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))) {
      const r = await this.db.tx(async (c) => {
        const j = await this.db.one('SELECT * FROM print_job WHERE id = $1 FOR UPDATE', [ev.job_id], c);
        // Chỉ nhận sự kiện của lệnh đã nhả tới đúng máy đó (bản 1.5 mới có nhả offline tại agent)
        if (!j || !j.printer_id) return { accepted: false, reason: 'JOB_NOT_RELEASED' };
        if (ev.printer_id && ev.printer_id !== j.printer_id) return { accepted: false, reason: 'PRINTER_MISMATCH' };
        const ins = await c.query(
          `INSERT INTO print_event (event_id, job_id, printer_id, event_type, sheets, detail, occurred_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (event_id) DO NOTHING`,
          [ev.event_id, ev.job_id, ev.printer_id ?? j.printer_id, ev.event_type, Math.max(0, ev.sheets | 0), ev.detail ?? null, ev.occurred_at],
        );
        if (!ins.rowCount) return { accepted: true, reason: 'DUPLICATE' };
        if (!['RELEASED', 'PRINTING'].includes(j.status)) return { accepted: true, reason: 'JOB_ALREADY_FINISHED' };
        const printed = Math.min(j.sheets_planned, Math.max(j.sheets_printed, ev.sheets | 0));
        if (ev.event_type === 'PROGRESS' || ev.event_type === 'RELEASED') {
          await c.query(`UPDATE print_job SET status = 'PRINTING', sheets_printed = $2 WHERE id = $1`, [j.id, printed]);
          return { accepted: true };
        }
        const xong = ev.event_type === 'DONE' || printed >= j.sheets_planned;
        await this.chotLenh(c, j, xong ? (ev.event_type === 'DONE' ? Math.min(j.sheets_planned, ev.sheets | 0 || j.sheets_planned) : printed) : printed, xong ? 'COMPLETED' : 'PARTIAL', ev.event_type);
        canQuyetToan.add(j.id);
        return { accepted: true };
      });
      results.push({ event_id: ev.event_id, ...r });
    }
    for (const id of canQuyetToan) await this.quyetToan(id);
    return { results };
  }

  /** Chốt lệnh: tờ miễn phí dùng thật, tiền trừ theo số tờ thực in, file xóa ngay */
  private async chotLenh(c: PoolClient, j: any, printed: number, status: 'COMPLETED' | 'PARTIAL', reason: string) {
    const t = tinhTienTru(printed, j.free_sheets_held, j.unit_price, j.amount_held);
    if (j.incident_id) {
      const q = await this.db.one('SELECT original_value, sheets_planned FROM print_quote WHERE id = $1', [j.quote_id], c);
      const goc = q.original_value && q.sheets_planned ? Math.round((q.original_value * printed) / q.sheets_planned) : 0;
      await this.suCo.congDung(c, j.incident_id, j.user_id, printed - j.sheets_planned, goc);
      await c.query(
        `INSERT INTO incident_print (event_id, incident_id, user_id, print_job_id, sheets, original_value, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6, now()) ON CONFLICT DO NOTHING`,
        [`job:${j.id}`, j.incident_id, j.user_id, j.id, printed, goc],
      );
    } else if (j.free_sheets_held > 0) {
      await this.mienPhi.chot(c, j.user_id, j.quota_month, j.free_sheets_held, t.freeUsed);
    }
    await c.query(
      `UPDATE print_job SET status = $2, sheets_printed = $3, free_sheets_used = $4, amount_captured = $5, status_reason = $6,
         finished_at = now(), settlement = ${CAN_QUYET_TOAN} WHERE id = $1`,
      [j.id, status, printed, j.incident_id ? 0 : t.freeUsed, t.amount, status === 'PARTIAL' ? reason : null],
    );
    await c.query(`UPDATE print_file SET delete_after = now() WHERE id = $1`, [j.file_id]);
    if (status === 'PARTIAL') {
      await this.thongBao.gui({
        userId: j.user_id, kind: 'PRINT_PARTIAL', title: `Lệnh ${j.code} in được ${printed}/${j.sheets_planned} tờ`,
        body: j.payment_mode === 'PER_JOB' ? 'Phần chưa in được hoàn tự động về tài khoản đã thanh toán.' : 'Bạn chỉ bị trừ phần đã in. Gửi lệnh mới cho phần còn lại khi máy sẵn sàng.',
        data: { job_id: j.id },
      });
    }
  }

  /**
   * Kết thúc lệnh chưa in (hủy, hết hạn): nhả tờ miễn phí, hạn mức sự cố, đánh dấu nhả tiền.
   * Trả null nếu lệnh không còn ở trạng thái cho phép (ví dụ vừa được nhả tại máy).
   */
  async ketThucChuaIn(jobId: string, status: 'CANCELLED' | 'EXPIRED', reason: string) {
    return this.db.tx(async (c) => {
      const j = await this.db.one(
        `SELECT * FROM print_job WHERE id = $1 AND status IN ('AWAITING_PAYMENT','HELD','HOLD_FAILED','PENDING_HOLD') FOR UPDATE`,
        [jobId],
        c,
      );
      if (!j) return null;
      if (status === 'CANCELLED' && j.status === 'PENDING_HOLD') return null;
      if (j.incident_id) await this.suCo.congDung(c, j.incident_id, j.user_id, -j.sheets_planned, 0);
      else if (j.free_sheets_held > 0) await this.mienPhi.chot(c, j.user_id, j.quota_month, j.free_sheets_held, 0);
      await c.query(
        `UPDATE print_job SET status = $2, status_reason = $3, finished_at = now(), settlement = ${CAN_QUYET_TOAN} WHERE id = $1`,
        [j.id, status, reason],
      );
      await c.query(`UPDATE print_file SET delete_after = now() WHERE id = $1`, [j.file_id]);
      return j;
    });
  }

  /**
   * Quyết toán sau khi lệnh kết thúc. Idempotent theo job_id.
   *  - WALLET: trừ theo số tờ thực in (COMPLETED/PARTIAL) hoặc nhả khoản giữ (CANCELLED/EXPIRED).
   *  - PER_JOB: hoàn phần đã trả mà không in (in thiếu, hủy, hết hạn, tiền về muộn) về đúng nguồn thanh toán.
   */
  async quyetToan(jobId: string) {
    const j = await this.db.one(`SELECT * FROM print_job WHERE id = $1 AND settlement = 'PENDING'`, [jobId]);
    if (!j) return;
    try {
      const daIn = j.status === 'COMPLETED' || j.status === 'PARTIAL';
      if (j.payment_mode === 'WALLET' && j.hold_ref) {
        if (daIn) await this.be2.truTien(j.hold_ref, j.amount_captured, `${j.id}:capture`);
        else await this.be2.nhaTien(j.hold_ref, `${j.id}:release`);
        await this.db.exec(`UPDATE print_job SET settlement = 'DONE' WHERE id = $1`, [j.id]);
      } else {
        const hoan = Number(j.amount_paid) - (daIn ? Number(j.amount_captured) : 0);
        if (hoan > 0 && j.payment_ref) {
          await this.be2.hoanTien({ paymentRef: j.payment_ref, amount: hoan, reason: daIn ? 'PRINT_PARTIAL' : `JOB_${j.status}`, idempotencyKey: `${j.id}:auto-refund` });
        }
        await this.db.exec(`UPDATE print_job SET settlement = 'DONE', amount_refunded = $2 WHERE id = $1`, [j.id, Math.max(hoan, 0)]);
      }
    } catch (e) {
      await this.db.exec('UPDATE print_job SET settlement_attempts = settlement_attempts + 1 WHERE id = $1', [j.id]);
      this.log.warn(`Quyết toán lệnh ${j.code} chưa xong, sẽ thử lại: ${(e as Error).message}`);
    }
  }

  // ===================== SQ-06: hết hạn =====================

  async xuLyHetHan(): Promise<number> {
    const ds = await this.db.many(
      `SELECT id, user_id, code, status FROM print_job WHERE status IN ('AWAITING_PAYMENT','HELD','HOLD_FAILED') AND expires_at < now() LIMIT 500`,
    );
    let n = 0;
    for (const r of ds) {
      const chuaTra = r.status === 'AWAITING_PAYMENT';
      const j = await this.ketThucChuaIn(r.id, 'EXPIRED', chuaTra ? 'PAYMENT_TIMEOUT' : 'HOLD_TIMEOUT');
      if (!j) continue; // vừa được nhả tại máy
      n++;
      await this.quyetToan(r.id);
      if (chuaTra) continue;
      const body = j.payment_mode === 'PER_JOB' ? 'Tiền đã trả được hoàn về tài khoản thanh toán' : 'Tiền giữ tạm đã được nhả lại vào ví';
      await this.thongBao.gui({ userId: r.user_id, kind: 'PRINT_EXPIRED', title: `Lệnh in ${r.code} đã hết hạn`, body, data: { job_id: r.id } });
    }
    return n;
  }

  async quyetToanTon(): Promise<void> {
    const ds = await this.db.many(`SELECT id FROM print_job WHERE settlement = 'PENDING' AND settlement_attempts < 50 ORDER BY finished_at LIMIT 200`);
    for (const r of ds) await this.quyetToan(r.id);
  }

  /** Lệnh nhả tại máy mà agent mất liên lạc quá lâu: cảnh báo để thủ thư kiểm tra (không tự trừ tiền) */
  dsLenhTreo(gio = 2) {
    return this.db.many(
      `SELECT id, code, campus_id, printer_id, printer_name, released_at, sheets_printed, sheets_planned FROM print_job
       WHERE status IN ('RELEASED','PRINTING') AND released_at < now() - make_interval(hours => $1)`,
      [gio],
    );
  }

  // ===================== tiện ích =====================

  private async maMoi(c: PoolClient) {
    for (let i = 0; i < 10; i++) {
      const code = sinhMaLenh();
      const dup = await this.db.one('SELECT 1 FROM print_job WHERE code = $1', [code], c);
      if (!dup) return code;
    }
    throw new Error('Không sinh được mã lệnh');
  }

  hienThi(j: any) {
    return {
      id: j.id, code: j.code, status: j.status, status_reason: j.status_reason, campus_id: j.campus_id, printer_id: j.printer_id,
      file_id: j.file_id, original_name: j.original_name,
      copies: j.copies, paper_size: j.paper_size, color: j.color, duplex: j.duplex, page_range: j.page_range,
      sheets_planned: j.sheets_planned, sheets_printed: j.sheets_printed,
      free_sheets_held: j.free_sheets_held, free_sheets_used: j.free_sheets_used,
      unit_price: j.unit_price, amount_held: j.amount_held, amount_captured: j.amount_captured,
      payment_mode: j.payment_mode, amount_paid: j.amount_paid, amount_refunded: j.amount_refunded, printer_name: j.printer_name,
      incident_mode: j.incident_mode, expires_at: j.expires_at, released_at: j.released_at, finished_at: j.finished_at, created_at: j.created_at,
    };
  }
}

/** Lệnh có tiền cần quyết toán sau khi kết thúc: đã giữ tiền ví, hoặc đã trả tiền theo lệnh */
const CAN_QUYET_TOAN = `CASE WHEN hold_ref IS NOT NULL OR amount_paid > 0 THEN 'PENDING' ELSE 'DONE' END`;

function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
