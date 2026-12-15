import { Injectable } from '@nestjs/common';
import { Db, Queryable } from '../../src/chung/db';

export interface AppUserRow {
  id: string;
  student_code: string | null;
  google_subject: string | null;
  email: string;
  full_name: string;
  user_group: 'STUDENT' | 'LECTURER' | 'STAFF';
  status: 'ACTIVE' | 'LOCKED' | 'GRADUATED' | 'ANONYMIZED';
  home_campus_id: string | null;
  last_synced_at: Date | null;
  inactive_since?: Date | null;
}

export interface StaffRow {
  user_id: string;
  role: 'LIBRARIAN' | 'ADMIN' | 'SUPPORT_L2' | 'ACCOUNTANT';
  mfa_required: boolean;
  allowed_networks: string[];
  campus_ids: string[];
}

@Injectable()
export class NguoiDungRepo {
  constructor(private readonly db: Db) {}

  theoId(id: string, q?: Queryable) {
    return this.db.one<AppUserRow>('SELECT * FROM app_user WHERE id = $1', [id], q);
  }
  theoGoogleSub(sub: string) {
    return this.db.one<AppUserRow>('SELECT * FROM app_user WHERE google_subject = $1', [sub]);
  }
  theoEmail(email: string) {
    return this.db.one<AppUserRow>('SELECT * FROM app_user WHERE email = $1', [email.toLowerCase()]);
  }
  theoMaSo(code: string, q?: Queryable) {
    return this.db.one<AppUserRow>('SELECT * FROM app_user WHERE student_code = $1', [code], q);
  }
  /** Tra theo mã thẻ từ/NFC/mã vạch đang hoạt động */
  theoThe(cardValue: string, q?: Queryable) {
    return this.db.one<AppUserRow>(
      `SELECT u.* FROM card_mapping c JOIN app_user u ON u.id = c.user_id WHERE c.card_value = $1 AND c.active`,
      [cardValue],
      q,
    );
  }
  /** Mã số SV hoặc mã thẻ, dùng ở quầy */
  async theoMaSoHoacThe(v: string, q?: Queryable) {
    return (await this.theoMaSo(v, q)) ?? (await this.theoThe(v, q));
  }

  async tao(u: Partial<AppUserRow> & { email: string; full_name: string }) {
    return (await this.db.one<AppUserRow>(
      `INSERT INTO app_user (email, full_name, google_subject, student_code, user_group, status, home_campus_id, last_synced_at)
       VALUES ($1,$2,$3,$4,COALESCE($5,'STUDENT'),COALESCE($6,'ACTIVE'),$7,$8) RETURNING *`,
      [u.email.toLowerCase(), u.full_name, u.google_subject ?? null, u.student_code ?? null, u.user_group ?? null, u.status ?? null, u.home_campus_id ?? null, u.last_synced_at ?? null],
    ))!;
  }

  async capNhat(id: string, f: Partial<AppUserRow>) {
    const keys = Object.keys(f) as (keyof AppUserRow)[];
    if (!keys.length) return this.theoId(id);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    return this.db.one<AppUserRow>(`UPDATE app_user SET ${sets} WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => f[k])]);
  }

  nhanSu(userId: string) {
    return this.db.one<StaffRow>(
      `SELECT s.user_id, s.role, s.mfa_required, s.allowed_networks,
              COALESCE(array_agg(sc.campus_id) FILTER (WHERE sc.campus_id IS NOT NULL), '{}') AS campus_ids
       FROM staff_account s LEFT JOIN staff_campus_scope sc ON sc.user_id = s.user_id
       WHERE s.user_id = $1 GROUP BY s.user_id`,
      [userId],
    );
  }

  /** Đã đồng ý phiên bản này và chưa rút lại */
  daDongY(userId: string, version: string) {
    return this.db.one('SELECT 1 FROM consent_record WHERE user_id = $1 AND consent_version = $2 AND withdrawn_at IS NULL', [userId, version]);
  }

  daBat2FA(userId: string) {
    return this.db.one('SELECT 1 FROM staff_mfa WHERE user_id = $1 AND enabled_at IS NOT NULL', [userId]);
  }
}
