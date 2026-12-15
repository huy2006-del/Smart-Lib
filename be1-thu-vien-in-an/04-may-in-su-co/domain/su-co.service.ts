import { Inject, Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { DichVuThongBao } from '../../src/chung/thong-bao';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { SuCoRepo } from '../data/su-co.repo';

/**
 * Chế độ in miễn phí khi sự cố, bản rút gọn cho pilot (BRD v1.1 mục 9; UC-37, 45).
 * Quản trị bật từ web khi cổng thanh toán/BE 2 lỗi; tự hết hạn sau INCIDENT_DEFAULT_HOURS.
 * Công tắc cục bộ tại agent và in khi server trung tâm sập (UC-50, SQ-08) dời sang bản 1.5.
 * Giao dịch "miễn phí do sự cố" giá trị 0, vẫn lưu số tờ và giá gốc để báo cáo thất thu.
 */
@Injectable()
export class SuCoService {
  constructor(
    private readonly db: Db,
    private readonly repo: SuCoRepo,
    private readonly thongBao: DichVuThongBao,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async batDau(admin: AuthUser, d: { scope: 'ALL' | 'CAMPUS'; campus_id?: string; reason: string; per_user_sheet_limit?: number; duration_hours?: number }, ip?: string) {
    if (d.scope === 'CAMPUS' && !d.campus_id) throw new AppError(422, 'CAMPUS_REQUIRED', 'Chọn cơ sở khi bật theo cơ sở');
    const dangBat = await this.db.one(
      `SELECT id FROM incident_mode WHERE ended_at IS NULL AND auto_end_at > now() AND (scope = 'ALL' OR ($1::uuid IS NOT NULL AND campus_id = $1) OR $2 = 'ALL')`,
      [d.campus_id ?? null, d.scope],
    );
    if (dangBat) throw new AppError(409, 'INCIDENT_ALREADY_ACTIVE', 'Đang có đợt sự cố bật cho phạm vi này');
    const gio = Math.min(d.duration_hours ?? this.cfg.rules.incidentDefaultHours, 24);
    const r = await this.db.one(
      `INSERT INTO incident_mode (scope, campus_id, source, activated_by, reason, per_user_sheet_limit, started_at, auto_end_at)
       VALUES ($1,$2,'WEB',$3,$4,$5, now(), now() + make_interval(hours => $6)) RETURNING *`,
      [d.scope, d.scope === 'ALL' ? null : d.campus_id, admin.id, d.reason, d.per_user_sheet_limit ?? this.cfg.rules.incidentDefaultSheetLimit, gio],
    );
    await this.be2.ghiAudit({ actorId: admin.id, action: 'INCIDENT_ON', targetType: 'INCIDENT', targetId: r.id, after: r, ip });
    await this.baoThuThu(r, 'Chế độ in miễn phí do sự cố đang BẬT');
    return r;
  }

  async ketThuc(admin: AuthUser, id: string, ip?: string) {
    const r = await this.db.one(`UPDATE incident_mode SET ended_at = now(), ended_by = $2 WHERE id = $1 AND ended_at IS NULL RETURNING *`, [id, admin.id]);
    if (!r) throw new AppError(409, 'INCIDENT_NOT_ACTIVE', 'Đợt sự cố đã kết thúc hoặc không tồn tại');
    await this.be2.ghiAudit({ actorId: admin.id, action: 'INCIDENT_OFF', targetType: 'INCIDENT', targetId: id, after: r, ip });
    await this.baoThuThu(r, 'Chế độ in miễn phí do sự cố đã TẮT');
    return r;
  }

  /** Cho app hiển thị banner */
  dangBat(campusId: string) {
    return this.repo.dangBat(campusId);
  }

  async ds(staff: AuthUser, campusId?: string) {
    if (campusId && !coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    return this.db.many(
      `SELECT i.*, (SELECT coalesce(sum(sheets_used),0) FROM incident_usage u WHERE u.incident_id = i.id) AS sheets_used,
              (SELECT coalesce(sum(original_value),0) FROM incident_usage u WHERE u.incident_id = i.id) AS lost_revenue
       FROM incident_mode i WHERE ($1::uuid IS NULL OR i.scope = 'ALL' OR i.campus_id = $1) ORDER BY i.started_at DESC LIMIT 100`,
      [campusId ?? null],
    );
  }

  /** Báo cáo thất thu của một đợt */
  async baoCao(staff: AuthUser, id: string) {
    const i = await this.db.one('SELECT * FROM incident_mode WHERE id = $1', [id]);
    if (!i) throw khongTimThay('đợt sự cố');
    if (i.campus_id && !coQuyenCoSo(staff, i.campus_id)) throw khongCoQuyen();
    const tong = await this.db.one(
      `SELECT count(*) AS prints, coalesce(sum(sheets),0) AS sheets, coalesce(sum(original_value),0) AS original_value, count(DISTINCT user_id) AS users
       FROM incident_print WHERE incident_id = $1`,
      [id],
    );
    const theoNguoi = await this.db.many(
      `SELECT u.user_id, a.student_code, u.sheets_used, u.original_value FROM incident_usage u LEFT JOIN app_user a ON a.id = u.user_id
       WHERE u.incident_id = $1 ORDER BY u.sheets_used DESC`,
      [id],
    );
    return { incident: i, totals: tong, by_user: theoNguoi };
  }

  /** Tự hết hạn: chốt ended_at = auto_end_at cho đợt quá giờ */
  @Cron('* * * * *', { name: 'su-co-tu-het-han' })
  async tuHetHan() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('su-co-tu-het-han', async () => {
      const ds = await this.db.many(`UPDATE incident_mode SET ended_at = auto_end_at WHERE ended_at IS NULL AND auto_end_at <= now() RETURNING *`);
      for (const r of ds) await this.baoThuThu(r, 'Chế độ sự cố đã tự hết hạn');
    });
  }

  private async baoThuThu(i: any, title: string) {
    const ds = await this.db.many(
      `SELECT DISTINCT s.user_id FROM staff_account s LEFT JOIN staff_campus_scope sc ON sc.user_id = s.user_id
       WHERE s.role = 'ADMIN' OR ($1::uuid IS NULL AND s.role = 'LIBRARIAN') OR sc.campus_id = $1`,
      [i.campus_id],
    );
    for (const s of ds) await this.thongBao.gui({ userId: s.user_id, kind: 'INCIDENT', title, body: i.reason, data: { incident_id: i.id } });
  }
}
