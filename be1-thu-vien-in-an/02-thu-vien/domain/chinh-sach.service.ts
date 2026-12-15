import { Inject, Injectable } from '@nestjs/common';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';

export interface ChinhSachNhap {
  user_group: string;
  material_type: string;
  max_items: number;
  loan_days: number;
  max_renewals: number;
  renew_days: number;
  fine_per_day: number;
  effective_from: string;
  effective_to?: string | null;
}

/** UC-41: chính sách mượn trả theo (nhóm bạn đọc, loại tài liệu), có ngày hiệu lực. */
@Injectable()
export class ChinhSachService {
  constructor(
    private readonly db: Db,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
  ) {}

  ds(conHieuLuc: boolean) {
    return this.db.many(
      `SELECT * FROM loan_policy WHERE ($1 = false OR effective_to IS NULL OR effective_to >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
       ORDER BY user_group, material_type, effective_from DESC`,
      [conHieuLuc],
    );
  }

  async tao(admin: AuthUser, d: ChinhSachNhap, ip?: string) {
    try {
      const r = await this.db.one(
        `INSERT INTO loan_policy (user_group, material_type, max_items, loan_days, max_renewals, renew_days, fine_per_day, effective_from, effective_to)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [d.user_group, d.material_type, d.max_items, d.loan_days, d.max_renewals, d.renew_days, d.fine_per_day, d.effective_from, d.effective_to ?? null],
      );
      await this.be2.ghiAudit({ actorId: admin.id, action: 'LOAN_POLICY_CREATE', targetType: 'LOAN_POLICY', targetId: r.id, after: r, ip });
      return r;
    } catch (e: any) {
      if (e.code === '23P01') throw new AppError(409, 'POLICY_OVERLAP', 'Trùng ngày hiệu lực với chính sách khác cùng nhóm và loại tài liệu. Hãy kết thúc chính sách cũ trước.');
      throw e;
    }
  }

  async ketThuc(admin: AuthUser, id: string, ngay: string, ip?: string) {
    const before = await this.db.one('SELECT * FROM loan_policy WHERE id = $1', [id]);
    if (!before) throw khongTimThay('chính sách');
    const r = await this.db.one('UPDATE loan_policy SET effective_to = $2 WHERE id = $1 RETURNING *', [id, ngay]);
    await this.be2.ghiAudit({ actorId: admin.id, action: 'LOAN_POLICY_END', targetType: 'LOAN_POLICY', targetId: id, before, after: r, ip });
    return r;
  }
}
