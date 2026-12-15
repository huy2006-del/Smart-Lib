import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { KHO_FILE, KhoFile } from '../../src/chung/luu-tru/kho-file';
import { bamSha256 } from '../../src/chung/xac-thuc/auth.guard';
import { AuthAgent, AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { HoSoService } from '../../01-dinh-danh-phan-quyen/domain/ho-so.service';
import { LenhInService } from '../../03-in-an/domain/lenh-in.service';
import { SuCoRepo } from '../data/su-co.repo';
import { bamMaCucBo, maDuManh } from './ma-cuc-bo';

/** Agent coi là mất kết nối nếu không heartbeat quá thời gian này */
export const AGENT_OFFLINE_GIAY = 120;

/**
 * Agent tại cơ sở (BRD 5.5): kết nối chủ động ra BE 1, không mở cổng từ ngoài vào.
 * Adapter theo hãng máy in nằm trong phần mềm agent; BE 1 lưu năng lực từng máy để chọn đúng máy.
 */
@Injectable()
export class AgentService {
  constructor(
    private readonly db: Db,
    private readonly hoSo: HoSoService,
    private readonly lenh: LenhInService,
    private readonly suCo: SuCoRepo,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(KHO_FILE) private readonly kho: KhoFile,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ----- Quản trị agent, máy in -----

  async dangKy(admin: AuthUser, campusId: string, name: string) {
    const secret = randomBytes(32).toString('base64url');
    const a = await this.db.one(
      `INSERT INTO site_agent (campus_id, name, secret_hash) VALUES ($1,$2,$3) RETURNING id, campus_id, name, created_at`,
      [campusId, name, bamSha256(secret)],
    );
    await this.be2.ghiAudit({ actorId: admin.id, action: 'AGENT_REGISTER', targetType: 'AGENT', targetId: a.id });
    // Khóa bí mật chỉ hiện một lần, cài vào cấu hình agent
    return { ...a, secret, auth_header: `Agent ${a.id}:${secret}` };
  }

  async doiKhoa(admin: AuthUser, id: string) {
    const secret = randomBytes(32).toString('base64url');
    const r = await this.db.exec('UPDATE site_agent SET secret_hash = $2 WHERE id = $1', [id, bamSha256(secret)]);
    if (!r) throw khongTimThay('agent');
    await this.be2.ghiAudit({ actorId: admin.id, action: 'AGENT_ROTATE_SECRET', targetType: 'AGENT', targetId: id });
    return { id, secret, auth_header: `Agent ${id}:${secret}` };
  }

  async datMaCucBo(admin: AuthUser, id: string, code: string) {
    if (!maDuManh(code)) throw new AppError(422, 'WEAK_CODE', 'Mã cần ít nhất 8 ký tự, gồm cả chữ và số');
    const r = await this.db.exec('UPDATE site_agent SET local_code_hash = $2 WHERE id = $1', [id, bamMaCucBo(code)]);
    if (!r) throw khongTimThay('agent');
    await this.be2.ghiAudit({ actorId: admin.id, action: 'AGENT_SET_LOCAL_CODE', targetType: 'AGENT', targetId: id });
    return { id, updated: true };
  }

  async ds(staff: AuthUser, campusId?: string) {
    if (campusId && !coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    if (!campusId && staff.role !== 'ADMIN' && staff.role !== 'SUPPORT_L2') throw khongCoQuyen('Cần chọn cơ sở');
    const agents = await this.db.many(
      `SELECT a.id, a.campus_id, a.name, a.version, a.last_heartbeat, (a.local_code_hash IS NOT NULL) AS has_local_code,
              (a.last_heartbeat > now() - make_interval(secs => $2)) AS online
       FROM site_agent a WHERE ($1::uuid IS NULL OR a.campus_id = $1) ORDER BY a.name`,
      [campusId ?? null, AGENT_OFFLINE_GIAY],
    );
    const printers = await this.db.many(`SELECT * FROM printer WHERE ($1::uuid IS NULL OR campus_id = $1) ORDER BY name`, [campusId ?? null]);
    return agents.map((a) => ({ ...a, status: a.online ? 'ONLINE' : 'OFFLINE', printers: printers.filter((p) => p.agent_id === a.id) }));
  }

  async themMayIn(admin: AuthUser, d: any) {
    const a = await this.db.one('SELECT campus_id FROM site_agent WHERE id = $1', [d.agent_id]);
    if (!a) throw khongTimThay('agent');
    const r = await this.db.one(
      `INSERT INTO printer (campus_id, agent_id, name, vendor, model, firmware, supports_user_auth, supports_copy_count, supports_color, supports_a3)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [a.campus_id, d.agent_id, d.name, d.vendor ?? null, d.model ?? null, d.firmware ?? null, !!d.supports_user_auth, !!d.supports_copy_count, !!d.supports_color, !!d.supports_a3],
    );
    await this.be2.ghiAudit({ actorId: admin.id, action: 'PRINTER_ADD', targetType: 'PRINTER', targetId: r.id, after: r });
    return r;
  }

  async suaMayIn(staff: AuthUser, id: string, d: any) {
    const p = await this.db.one('SELECT * FROM printer WHERE id = $1', [id]);
    if (!p) throw khongTimThay('máy in');
    if (!coQuyenCoSo(staff, p.campus_id)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    const cols = ['name', 'vendor', 'model', 'firmware', 'supports_user_auth', 'supports_copy_count', 'supports_color', 'supports_a3', 'status'];
    const keys = cols.filter((k) => d[k] !== undefined);
    if (!keys.length) return p;
    return this.db.one(`UPDATE printer SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => d[k])]);
  }

  // ----- Agent gọi -----

  /** Heartbeat: cập nhật trạng thái máy in; trả cấu hình sự cố và mã cục bộ (băm) để dùng khi mất mạng */
  async heartbeat(agent: AuthAgent, d: { version?: string; printers?: { id: string; status: string }[] }) {
    await this.db.exec('UPDATE site_agent SET last_heartbeat = now(), version = COALESCE($2, version) WHERE id = $1', [agent.id, d.version ?? null]);
    for (const p of d.printers ?? []) {
      await this.db.exec(`UPDATE printer SET status = $3 WHERE id = $1 AND agent_id = $2 AND status <> 'DISABLED'`, [p.id, agent.id, p.status]);
    }
    const a = await this.db.one('SELECT local_code_hash FROM site_agent WHERE id = $1', [agent.id]);
    const suCo = await this.suCo.dangBat(agent.campusId);
    return {
      server_time: new Date(),
      campus_id: agent.campusId,
      incident: suCo,
      local_code_hash: a.local_code_hash,
      incident_defaults: { duration_hours: this.cfg.rules.incidentDefaultHours, per_user_sheet_limit: this.cfg.rules.incidentDefaultSheetLimit },
    };
  }

  /** SQ-04 bước xác thực tại máy: quẹt thẻ hoặc quét QR động (QR dùng một lần) */
  async nhanDien(agent: AuthAgent, d: { card_value?: string; qr_payload?: string }) {
    let userId: string | null = null;
    if (d.qr_payload) userId = await this.hoSo.dungQr(d.qr_payload);
    else if (d.card_value) userId = (await this.db.one(`SELECT user_id FROM card_mapping WHERE card_value = $1 AND active`, [d.card_value]))?.user_id ?? null;
    if (!userId) throw new AppError(404, 'IDENTITY_NOT_FOUND', d.qr_payload ? 'QR không hợp lệ, đã hết hạn hoặc đã dùng' : 'Thẻ chưa được đăng ký');
    const u = await this.db.one('SELECT id, full_name, student_code, status FROM app_user WHERE id = $1', [userId]);
    if (u.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không được phép in');
    return {
      user: { id: u.id, student_code: u.student_code, display_name: anTen(u.full_name) },
      jobs: await this.lenh.lenhChoCuaNguoi(agent, u.id),
    };
  }

  /** UC-15: tạo QR ngân hàng để nạp tại máy cho lệnh thiếu tiền */
  async qrNapTaiMay(agent: AuthAgent, jobId: string, amount?: number) {
    const j = await this.db.one('SELECT user_id, campus_id, amount_held, status FROM print_job WHERE id = $1', [jobId]);
    if (!j || j.campus_id !== agent.campusId) throw khongTimThay('lệnh in');
    if (j.status !== 'HOLD_FAILED') throw new AppError(409, 'TOPUP_NOT_NEEDED', 'Lệnh không cần nạp thêm');
    return this.be2.taoQrNapTaiMay({ userId: j.user_id, amount: Math.max(amount ?? 0, j.amount_held) });
  }

  thuGiuLai(agent: AuthAgent, jobId: string) {
    return this.lenh.thuGiuLai(jobId, (j) => {
      if (j.campus_id !== agent.campusId) throw khongTimThay('lệnh in');
    });
  }

  /**
   * Bộ đệm cho chế độ mất mạng: lệnh HELD tại cơ sở + băm mã thẻ của chủ lệnh,
   * để agent vẫn in được lệnh đã giữ tiền khi server sập (BRD 9). Không gửi mã thẻ gốc.
   */
  async boDemOffline(agent: AuthAgent) {
    const jobs = await this.db.many(
      `SELECT j.id, j.code, j.user_id, j.copies, j.paper_size, j.color, j.duplex, j.page_range, j.sheets_planned, j.expires_at, f.pdf_storage_key
       FROM print_job j JOIN print_file f ON f.id = j.file_id
       WHERE j.campus_id = $1 AND j.status = 'HELD' AND j.expires_at > now() ORDER BY j.expires_at LIMIT 2000`,
      [agent.campusId],
    );
    const userIds = [...new Set(jobs.map((j) => j.user_id))];
    const cards = await this.db.many(`SELECT user_id, card_value FROM card_mapping WHERE active AND user_id = ANY($1)`, [userIds]);
    const users = await this.db.many(`SELECT id, student_code FROM app_user WHERE id = ANY($1)`, [userIds]);
    return {
      generated_at: new Date(),
      users: users.map((u) => ({
        user_id: u.id,
        student_code_sha256: u.student_code ? bamSha256(u.student_code) : null,
        card_sha256: cards.filter((c) => c.user_id === u.id).map((c) => bamSha256(c.card_value)),
      })),
      jobs: await Promise.all(
        jobs.map(async ({ pdf_storage_key, ...j }) => ({ ...j, download_url: await this.kho.urlTaiVe(pdf_storage_key, 3600) })),
      ),
    };
  }
}

/** Che bớt tên khi hiện trên màn hình máy in: "Nguyễn Minh Anh" → "N. M. Anh" */
export function anTen(full: string) {
  const p = full.trim().split(/\s+/);
  if (p.length <= 1) return full;
  return [...p.slice(0, -1).map((x) => x[0] + '.'), p[p.length - 1]].join(' ');
}
