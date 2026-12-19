import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { kiemTraDanhSachCidr, timCoSoTheoIp } from '../../src/chung/mang-thu-vien';
import { AppError, khongTimThay, xungDot } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';
import { NguoiDungRepo } from '../data/nguoi-dung.repo';

/** Tiền tố nội dung QR động. Agent/quầy nhận chuỗi này và gửi nonce về BE 1. */
export const QR_PREFIX = 'SLQR1.';

@Injectable()
export class HoSoService {
  constructor(
    private readonly db: Db,
    private readonly repo: NguoiDungRepo,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** UC-02: hồ sơ, quyền và trạng thái đồng ý dữ liệu */
  async hoSo(u: AuthUser) {
    const user = await this.repo.theoId(u.id);
    if (!user) throw khongTimThay('tài khoản');
    const quyen = await this.quyen(u.id);
    const consent = await this.repo.daDongY(u.id, this.cfg.auth.consentVersion);
    const cards = await this.db.many(
      `SELECT id, card_type, card_value, active FROM card_mapping WHERE user_id = $1 ORDER BY created_at`,
      [u.id],
    );
    return {
      user,
      role: u.role ?? null,
      campus_ids: u.campusIds,
      ...quyen,
      consent_required: !consent,
      consent_version: this.cfg.auth.consentVersion,
      cards,
    };
  }

  /**
   * Quyền mượn/in tính ở BE (BRD 11). Không mượn mới khi còn sách quá hạn
   * (và khi còn phạt chưa trả nếu bật BLOCK_BORROW_ON_UNPAID_FINES).
   */
  async quyen(userId: string) {
    const r = await this.db.one<{ status: string; overdue: number; unpaid: number }>(
      `SELECT u.status,
        (SELECT count(*) FROM loan l WHERE l.user_id = u.id AND l.returned_at IS NULL
           AND l.due_date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS overdue,
        (SELECT count(*) FROM fine f WHERE f.user_id = u.id AND f.status = 'UNPAID') AS unpaid
       FROM app_user u WHERE u.id = $1`,
      [userId],
    );
    if (!r) throw khongTimThay('tài khoản');
    const consent = await this.repo.daDongY(userId, this.cfg.auth.consentVersion);
    const active = r.status === 'ACTIVE';
    const reasons: string[] = [];
    if (!active) reasons.push(`ACCOUNT_${r.status}`);
    // Chưa đồng ý hoặc đã rút đồng ý xử lý dữ liệu thì không mượn, không in (chỉ xem)
    if (!consent) reasons.push('CONSENT_REQUIRED');
    if (r.overdue > 0) reasons.push('HAS_OVERDUE');
    if (this.cfg.rules.blockBorrowOnUnpaidFines && r.unpaid > 0) reasons.push('HAS_UNPAID_FINES');
    return { can_borrow: reasons.length === 0, can_print: active && !!consent, borrow_block_reasons: reasons };
  }

  async dongY(userId: string, version: string) {
    if (version !== this.cfg.auth.consentVersion) {
      throw new AppError(422, 'CONSENT_VERSION_MISMATCH', `Phiên bản hiện hành là ${this.cfg.auth.consentVersion}`);
    }
    await this.db.exec(
      `INSERT INTO consent_record (user_id, consent_version) VALUES ($1, $2)
       ON CONFLICT (user_id, consent_version) DO UPDATE SET accepted_at = now(), withdrawn_at = NULL WHERE consent_record.withdrawn_at IS NOT NULL`,
      [userId, version],
    );
    return { consent_version: version, accepted: true };
  }

  /** Khóa/mở khóa thủ công (vi phạm nội quy, nghi gian lận). Đồng bộ Google lần sau không tự mở lại tài khoản bị khóa tay. */
  async khoaThuCong(userId: string, khoa: boolean) {
    const u = await this.repo.theoId(userId);
    if (!u || u.status === 'ANONYMIZED') throw khongTimThay('bạn đọc');
    if (khoa && u.status !== 'ACTIVE') throw new AppError(409, 'ACCOUNT_NOT_ACTIVE', 'Tài khoản không ở trạng thái hoạt động');
    if (!khoa && u.status !== 'LOCKED') throw new AppError(409, 'ACCOUNT_NOT_LOCKED', 'Tài khoản không bị khóa');
    return this.db.one(
      `UPDATE app_user SET status = $2::varchar, inactive_since = CASE WHEN $2::varchar = 'LOCKED' THEN now() ELSE NULL END, last_synced_at = now() WHERE id = $1
       RETURNING id, student_code, full_name, status`,
      [userId, khoa ? 'LOCKED' : 'ACTIVE'],
    );
  }

  /** UC-03: QR động thay thẻ, hết hạn sau vài chục giây, chỉ dùng một lần. */
  async taoQr(userId: string) {
    const user = await this.repo.theoId(userId);
    if (!user || user.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không hoạt động');
    const nonce = randomBytes(24).toString('base64url');
    const expires = new Date(Date.now() + this.cfg.auth.qrTtlSeconds * 1000);
    await this.db.exec('INSERT INTO qr_token (nonce, user_id, expires_at) VALUES ($1, $2, $3)', [nonce, userId, expires]);
    // Dọn QR cũ của chính người này
    await this.db.exec(`DELETE FROM qr_token WHERE user_id = $1 AND expires_at < now() - interval '1 hour'`, [userId]);
    return { qr_payload: QR_PREFIX + nonce, expires_at: expires, ttl_seconds: this.cfg.auth.qrTtlSeconds };
  }

  /**
   * Đổi QR thành người dùng: một lần duy nhất (chống dùng lại QR đã chụp, BRD 10.3).
   * Trả null nếu QR sai, hết hạn hoặc đã dùng.
   */
  async dungQr(payload: string): Promise<string | null> {
    const nonce = payload.startsWith(QR_PREFIX) ? payload.slice(QR_PREFIX.length) : payload;
    const r = await this.db.one<{ user_id: string }>(
      `UPDATE qr_token SET used_at = now() WHERE nonce = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
      [nonce],
    );
    return r?.user_id ?? null;
  }

  // ===== Quản trị thẻ (ánh xạ số SV ↔ thẻ từ/NFC/mã vạch, BRD 4.1) =====

  async themThe(userId: string, cardType: string, cardValue: string) {
    const user = await this.repo.theoId(userId);
    if (!user) throw khongTimThay('bạn đọc');
    const exist = await this.db.one('SELECT user_id FROM card_mapping WHERE card_value = $1', [cardValue]);
    if (exist) throw xungDot('CARD_IN_USE', 'Mã thẻ đã gắn với tài khoản khác');
    return this.db.one(
      `INSERT INTO card_mapping (user_id, card_type, card_value) VALUES ($1, $2, $3) RETURNING *`,
      [userId, cardType, cardValue],
    );
  }

  async khoaThe(cardId: string) {
    const r = await this.db.one('UPDATE card_mapping SET active = false WHERE id = $1 RETURNING *', [cardId]);
    if (!r) throw khongTimThay('thẻ');
    return r;
  }

  /** UC-32: tra cứu bạn đọc theo tên, email, mã số SV hoặc mã thẻ */
  timBanDoc(q: string, limit = 20) {
    return this.db.many(
      `SELECT u.id, u.student_code, u.email, u.full_name, u.user_group, u.status, u.home_campus_id,
        (SELECT count(*) FROM loan l WHERE l.user_id = u.id AND l.returned_at IS NULL) AS open_loans,
        (SELECT coalesce(sum(amount),0) FROM fine f WHERE f.user_id = u.id AND f.status = 'UNPAID') AS unpaid_fines
       FROM app_user u
       WHERE u.student_code = $1 OR u.email ILIKE $2 OR u.full_name ILIKE $2
          OR u.id IN (SELECT user_id FROM card_mapping WHERE card_value = $1)
       ORDER BY u.full_name LIMIT $3`,
      [q, `%${q}%`, limit],
    );
  }

  // ===== Quản lý nhân sự (UC-47) =====

  dsNhanSu() {
    return this.db.many(
      `SELECT s.user_id, u.email, u.full_name, s.role, s.mfa_required, s.allowed_networks,
              COALESCE(array_agg(sc.campus_id) FILTER (WHERE sc.campus_id IS NOT NULL), '{}') AS campus_ids
       FROM staff_account s JOIN app_user u ON u.id = s.user_id
       LEFT JOIN staff_campus_scope sc ON sc.user_id = s.user_id
       GROUP BY s.user_id, u.email, u.full_name ORDER BY u.full_name`,
    );
  }

  async datNhanSu(userId: string, d: { role: string; campus_ids: string[]; allowed_networks?: string[] }) {
    const user = await this.repo.theoId(userId);
    if (!user) throw khongTimThay('tài khoản');
    if (d.role === 'LIBRARIAN' && d.campus_ids.length === 0) {
      throw new AppError(422, 'CAMPUS_SCOPE_REQUIRED', 'Thủ thư phải gắn ít nhất một cơ sở');
    }
    // v1.1: mọi nhân sự bắt buộc xác thực hai lớp (BRD 8 sửa đổi)
    const mfa = true;
    return this.db.tx(async (c) => {
      const before = await this.repo.nhanSu(userId);
      await c.query(
        `INSERT INTO staff_account (user_id, role, mfa_required, allowed_networks) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, mfa_required = EXCLUDED.mfa_required, allowed_networks = EXCLUDED.allowed_networks`,
        [userId, d.role, mfa, JSON.stringify(d.allowed_networks ?? [])],
      );
      await c.query('DELETE FROM staff_campus_scope WHERE user_id = $1', [userId]);
      for (const cid of d.campus_ids) {
        await c.query('INSERT INTO staff_campus_scope (user_id, campus_id) VALUES ($1, $2)', [userId, cid]);
      }
      return { before, after: { user_id: userId, role: d.role, mfa_required: mfa, campus_ids: d.campus_ids, allowed_networks: d.allowed_networks ?? [] } };
    });
  }

  async xoaNhanSu(userId: string) {
    await this.db.tx(async (c) => {
      await c.query('DELETE FROM staff_campus_scope WHERE user_id = $1', [userId]);
      await c.query('DELETE FROM staff_account WHERE user_id = $1', [userId]);
    });
  }

  dsCoSo() {
    return this.db.many('SELECT * FROM campus ORDER BY code');
  }

  /** App gọi khi mở màn tự mượn hoặc in: tự điền cơ sở theo Wi-Fi thư viện đang kết nối */
  async coSoTheoMang(ip: string) {
    const cs = await timCoSoTheoIp(this.db, ip);
    return { in_library_network: !!cs, campus: cs };
  }

  /** Quản trị đặt dải IP Wi-Fi riêng cho một cơ sở; không được trùng dải của cơ sở khác */
  async datMangCoSo(campusId: string, cidrs: string[]) {
    const ds = [...new Set(cidrs.map((c) => c.trim()).filter(Boolean))];
    const khac = await this.db.many<{ code: string; self_service_networks: string[] }>(
      'SELECT code, self_service_networks FROM campus WHERE id <> $1', [campusId]);
    kiemTraDanhSachCidr(ds, khac.map((k) => ({ code: k.code, nets: k.self_service_networks ?? [] })));
    const r = await this.db.one('UPDATE campus SET self_service_networks = $2::jsonb WHERE id = $1 RETURNING *', [campusId, JSON.stringify(ds)]);
    if (!r) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy cơ sở');
    return r;
  }

  taoCoSo(code: string, name: string, isPilot: boolean) {
    return this.db.one('INSERT INTO campus (code, name, is_pilot) VALUES ($1,$2,$3) RETURNING *', [code, name, isPilot]);
  }
}
