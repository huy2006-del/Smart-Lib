import { Inject, Injectable, Logger } from '@nestjs/common';
import { PoolClient } from 'pg';
import { BE2_CLIENT, Be2Client, Be2Error } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { KHO_FILE, KhoFile } from '../../src/chung/luu-tru/kho-file';
import { thangVN } from '../../src/chung/thoi-gian';
import { DichVuThongBao } from '../../src/chung/thong-bao';
import { AuthAgent, AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { SuCoRepo } from '../../04-agent-su-co/data/su-co.repo';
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
  event_type: 'RELEASED' | 'PROGRESS' | 'JAM' | 'OUT_OF_TONER' | 'ERROR' | 'DONE';
  sheets: number;
  detail?: string;
  occurred_at: string;
}

const TRANG_THAI_KET_THUC_LOI = ['JAM', 'OUT_OF_TONER', 'ERROR'];

/**
 * Lệnh in giữ lệnh (BRD 5.1, 5.3; SQ-03, SQ-04, SQ-06).
 * Nguyên tắc: đổi trạng thái trong DB trước (transaction), gọi tiền sang BE 2 sau với Idempotency-Key = job_id.
 * Gọi BE 2 lỗi thì đánh dấu settlement = PENDING và job định kỳ gọi lại, không bao giờ trừ hai lần.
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
      const j = await this.db.one(
        `INSERT INTO print_job (code, user_id, file_id, quote_id, campus_id, copies, paper_size, color, duplex, page_range, sheets_planned,
           free_sheets_held, unit_price, amount_held, price_snapshot_id, quota_month, status, incident_mode, incident_id, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19, now() + make_interval(hours => $20)) RETURNING *`,
        [await this.maMoi(c), u.id, q.file_id, q.id, q.campus_id, q.copies, q.paper_size, q.color, q.duplex, q.page_range, q.sheets_planned,
          q.free_sheets, q.unit_price, q.total, q.price_snapshot_id, month, coTien ? 'PENDING_HOLD' : 'HELD', !!q.incident_id, q.incident_id,
          this.cfg.rules.printJobHoldHours],
        c,
      );
      // File sống ít nhất tới khi lệnh hết hạn
      await c.query(`UPDATE print_file SET delete_after = GREATEST(delete_after, $2::timestamptz + interval '1 hour') WHERE id = $1`, [q.file_id, j.expires_at]);
      return j;
    });

    if (job.status === 'HELD') return this.hienThi(job);
    return this.giuTien(job);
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

  // ===================== SQ-04: agent nhả lệnh, sự kiện in =====================

  /** Lệnh chờ nhả của một người tại cơ sở của agent (sau khi quẹt thẻ / quét QR) */
  async lenhChoCuaNguoi(agent: AuthAgent, userId: string) {
    const rows = await this.db.many(
      `SELECT j.*, f.page_count FROM print_job j JOIN print_file f ON f.id = j.file_id
       WHERE j.user_id = $1 AND j.campus_id = $2 AND j.expires_at > now()
         AND (j.status = 'HELD' OR (j.status = 'HOLD_FAILED' AND j.status_reason = 'INSUFFICIENT_FUNDS'))
       ORDER BY j.created_at`,
      [userId, agent.campusId],
    );
    return rows.map((r) => ({
      id: r.id, code: r.code, status: r.status, needs_topup: r.status === 'HOLD_FAILED',
      copies: r.copies, paper_size: r.paper_size, color: r.color, duplex: r.duplex, page_range: r.page_range,
      sheets_planned: r.sheets_planned, amount: r.amount_held, expires_at: r.expires_at,
    }));
  }

  async nhaLenh(agent: AuthAgent, jobId: string, printerId: string, userId: string) {
    const printer = await this.db.one('SELECT * FROM printer WHERE id = $1 AND agent_id = $2', [printerId, agent.id]);
    if (!printer) throw new AppError(404, 'PRINTER_NOT_FOUND', 'Máy in không thuộc agent này');
    if (['ERROR', 'OFFLINE', 'DISABLED'].includes(printer.status)) throw new AppError(409, 'PRINTER_UNAVAILABLE', 'Máy in đang không sẵn sàng');
    const j0 = await this.db.one('SELECT color, paper_size FROM print_job WHERE id = $1', [jobId]);
    if (j0 && j0.color === 'COLOR' && !printer.supports_color) throw new AppError(422, 'PRINTER_NO_COLOR', 'Máy này không in màu');
    if (j0 && j0.paper_size === 'A3' && !printer.supports_a3) throw new AppError(422, 'PRINTER_NO_A3', 'Máy này không in khổ A3');
    // HELD → RELEASED nguyên tử: chặn nhả hai lần
    const j = await this.db.one(
      `UPDATE print_job SET status = 'RELEASED', printer_id = $2, agent_id = $3, released_at = now()
       WHERE id = $1 AND status = 'HELD' AND campus_id = $4 AND user_id = $5 AND expires_at > now() RETURNING *`,
      [jobId, printerId, agent.id, agent.campusId, userId],
    );
    if (!j) throw new AppError(409, 'JOB_NOT_RELEASABLE', 'Lệnh không thể nhả (đã nhả, hết hạn, hoặc không thuộc người/cơ sở này)');
    const f = await this.db.one('SELECT pdf_storage_key FROM print_file WHERE id = $1', [j.file_id]);
    return {
      job: this.hienThi(j),
      download_url: await this.kho.urlTaiVe(f.pdf_storage_key, 300),
      print: { copies: j.copies, paper_size: j.paper_size, color: j.color, duplex: j.duplex, page_range: j.page_range },
    };
  }

  /** Ghi sự kiện in từ agent; chống trùng theo event_id; DONE/JAM... thì chốt lệnh và trừ tiền */
  async ghiSuKien(agent: AuthAgent, events: SuKienIn[]) {
    const results: { event_id: string; accepted: boolean; reason?: string }[] = [];
    const canQuyetToan = new Set<string>();
    for (const ev of [...events].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))) {
      const r = await this.db.tx(async (c) => {
        const j = await this.db.one('SELECT * FROM print_job WHERE id = $1 FOR UPDATE', [ev.job_id], c);
        // Lệnh HELD được agent nhả khi mất kết nối (SQ-08): nhận về agent này khi đồng bộ
        const nhaOffline = j && j.status === 'HELD' && j.campus_id === agent.campusId;
        if (!j || (j.agent_id !== agent.id && !nhaOffline)) return { accepted: false, reason: 'JOB_NOT_OWNED' };
        if (nhaOffline) {
          await c.query(`UPDATE print_job SET status = 'RELEASED', agent_id = $2, released_at = $3 WHERE id = $1`, [j.id, agent.id, ev.occurred_at]);
          j.status = 'RELEASED';
          j.agent_id = agent.id;
        }
        const ins = await c.query(
          `INSERT INTO print_event (event_id, job_id, agent_id, event_type, sheets, detail, occurred_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (event_id) DO NOTHING`,
          [ev.event_id, ev.job_id, agent.id, ev.event_type, Math.max(0, ev.sheets | 0), ev.detail ?? null, ev.occurred_at],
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
        `INSERT INTO incident_print (event_id, incident_id, user_id, agent_id, print_job_id, sheets, original_value, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7, now()) ON CONFLICT DO NOTHING`,
        [`job:${j.id}`, j.incident_id, j.user_id, j.agent_id, j.id, printed, goc],
      );
    } else if (j.free_sheets_held > 0) {
      await this.mienPhi.chot(c, j.user_id, j.quota_month, j.free_sheets_held, t.freeUsed);
    }
    await c.query(
      `UPDATE print_job SET status = $2, sheets_printed = $3, free_sheets_used = $4, amount_captured = $5, status_reason = $6,
         finished_at = now(), settlement = CASE WHEN hold_ref IS NULL THEN 'DONE' ELSE 'PENDING' END WHERE id = $1`,
      [j.id, status, printed, j.incident_id ? 0 : t.freeUsed, t.amount, status === 'PARTIAL' ? reason : null],
    );
    await c.query(`UPDATE print_file SET delete_after = now() WHERE id = $1`, [j.file_id]);
    if (status === 'PARTIAL') {
      await this.thongBao.gui({
        userId: j.user_id, kind: 'PRINT_PARTIAL', title: `Lệnh ${j.code} in được ${printed}/${j.sheets_planned} tờ`,
        body: 'Bạn chỉ bị trừ phần đã in. Gửi lệnh mới cho phần còn lại khi máy sẵn sàng.', data: { job_id: j.id },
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
        `SELECT * FROM print_job WHERE id = $1 AND status IN ('HELD','HOLD_FAILED','PENDING_HOLD') FOR UPDATE`,
        [jobId],
        c,
      );
      if (!j) return null;
      if (status === 'CANCELLED' && j.status === 'PENDING_HOLD') return null;
      if (j.incident_id) await this.suCo.congDung(c, j.incident_id, j.user_id, -j.sheets_planned, 0);
      else if (j.free_sheets_held > 0) await this.mienPhi.chot(c, j.user_id, j.quota_month, j.free_sheets_held, 0);
      await c.query(
        `UPDATE print_job SET status = $2, status_reason = $3, finished_at = now(),
           settlement = CASE WHEN hold_ref IS NULL THEN 'DONE' ELSE 'PENDING' END WHERE id = $1`,
        [j.id, status, reason],
      );
      await c.query(`UPDATE print_file SET delete_after = now() WHERE id = $1`, [j.file_id]);
      return j;
    });
  }

  /** Gọi BE 2 trừ (COMPLETED/PARTIAL) hoặc nhả (CANCELLED/EXPIRED). Idempotent theo job_id. */
  async quyetToan(jobId: string) {
    const j = await this.db.one(`SELECT * FROM print_job WHERE id = $1 AND settlement = 'PENDING'`, [jobId]);
    if (!j) return;
    try {
      if (j.status === 'COMPLETED' || j.status === 'PARTIAL') await this.be2.truTien(j.hold_ref, j.amount_captured, `${j.id}:capture`);
      else await this.be2.nhaTien(j.hold_ref, `${j.id}:release`);
      await this.db.exec(`UPDATE print_job SET settlement = 'DONE' WHERE id = $1`, [j.id]);
    } catch (e) {
      await this.db.exec('UPDATE print_job SET settlement_attempts = settlement_attempts + 1 WHERE id = $1', [j.id]);
      this.log.warn(`Quyết toán lệnh ${j.code} chưa xong, sẽ thử lại: ${(e as Error).message}`);
    }
  }

  // ===================== SQ-06: hết hạn =====================

  async xuLyHetHan(): Promise<number> {
    const ds = await this.db.many(
      `SELECT id, user_id, code FROM print_job WHERE status IN ('HELD','HOLD_FAILED') AND expires_at < now() LIMIT 500`,
    );
    let n = 0;
    for (const r of ds) {
      const j = await this.ketThucChuaIn(r.id, 'EXPIRED', 'HOLD_TIMEOUT');
      if (!j) continue; // vừa được nhả tại máy
      n++;
      await this.quyetToan(r.id);
      await this.thongBao.gui({ userId: r.user_id, kind: 'PRINT_EXPIRED', title: `Lệnh in ${r.code} đã hết hạn`, body: 'Tiền giữ tạm đã được nhả lại vào ví', data: { job_id: r.id } });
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
      `SELECT id, code, campus_id, agent_id, printer_id, released_at, sheets_printed, sheets_planned FROM print_job
       WHERE status IN ('RELEASED','PRINTING') AND released_at < now() - make_interval(hours => $1)`,
      [gio],
    );
  }

  // ===================== Gọi từ BE 2 =====================

  /** SQ-07: hoàn tiền in lỗi thì hoàn cả tờ miễn phí đã trừ (một lần cho mỗi lệnh) */
  async hoanToMienPhi(jobId: string) {
    return this.db.tx(async (c) => {
      const j = await this.db.one('SELECT * FROM print_job WHERE id = $1 FOR UPDATE', [jobId], c);
      if (!j) throw khongTimThay('lệnh in');
      if (j.free_refunded || j.free_sheets_used === 0) return { refunded_sheets: 0, already: j.free_refunded };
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
      return { refunded_sheets: j.free_sheets_used, year_month: thang };
    });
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
      incident_mode: j.incident_mode, expires_at: j.expires_at, released_at: j.released_at, finished_at: j.finished_at, created_at: j.created_at,
    };
  }
}

function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
