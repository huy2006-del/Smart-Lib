import { Inject, Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { DichVuThongBao } from '../../src/chung/thong-bao';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';

/** UC-08: đặt trước sách đang có người mượn, báo khi có sách. */
@Injectable()
export class DatTruocService {
  constructor(
    private readonly db: Db,
    private readonly thongBao: DichVuThongBao,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async dat(u: AuthUser, titleId: string, campusId: string) {
    const title = await this.db.one('SELECT id, material_type FROM title WHERE id = $1', [titleId]);
    if (!title) throw khongTimThay('đầu sách');
    const coSan = await this.db.one(
      `SELECT count(*) AS n FROM copy WHERE title_id = $1 AND campus_id = $2 AND status = 'AVAILABLE'`,
      [titleId, campusId],
    );
    if (coSan.n > 0) throw new AppError(409, 'COPY_AVAILABLE', 'Sách đang có sẵn tại cơ sở, bạn có thể mượn ngay');
    const tong = await this.db.one(`SELECT count(*) AS n FROM copy WHERE title_id = $1 AND campus_id = $2 AND status <> 'LOST'`, [titleId, campusId]);
    if (tong.n === 0) throw new AppError(422, 'NO_COPY_AT_CAMPUS', 'Cơ sở này không có bản sách nào');
    const dangMuon = await this.db.one(
      `SELECT 1 FROM loan l JOIN copy c ON c.id = l.copy_id WHERE l.user_id = $1 AND c.title_id = $2 AND l.returned_at IS NULL`,
      [u.id, titleId],
    );
    if (dangMuon) throw new AppError(409, 'ALREADY_BORROWED', 'Bạn đang mượn đầu sách này');
    const r = await this.db.one(
      `INSERT INTO reservation (title_id, user_id, pickup_campus_id) VALUES ($1, $2, $3) RETURNING *`,
      [titleId, u.id, campusId],
    );
    return { ...r, queue_position: await this.viTri(r.id) };
  }

  async viTri(reservationId: string): Promise<number> {
    const r = await this.db.one(
      `SELECT count(*) AS n FROM reservation r2, reservation r
       WHERE r.id = $1 AND r2.title_id = r.title_id AND r2.pickup_campus_id = r.pickup_campus_id
         AND r2.status = 'WAITING' AND r2.created_at <= r.created_at`,
      [reservationId],
    );
    return r.n;
  }

  async cuaToi(u: AuthUser) {
    return this.db.many(
      `SELECT r.*, t.name AS title_name,
        CASE WHEN r.status = 'WAITING' THEN (
          SELECT count(*) FROM reservation r2 WHERE r2.title_id = r.title_id AND r2.pickup_campus_id = r.pickup_campus_id
            AND r2.status = 'WAITING' AND r2.created_at <= r.created_at) END AS queue_position
       FROM reservation r JOIN title t ON t.id = r.title_id
       WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
      [u.id],
    );
  }

  async huy(u: AuthUser, id: string) {
    return this.db.tx(async (c) => {
      const r = await this.db.one('SELECT * FROM reservation WHERE id = $1 FOR UPDATE', [id], c);
      if (!r || r.user_id !== u.id) throw khongTimThay('lượt đặt trước');
      if (!['WAITING', 'READY'].includes(r.status)) throw new AppError(409, 'RESERVATION_CLOSED', 'Lượt đặt trước đã kết thúc');
      await c.query(`UPDATE reservation SET status = 'CANCELLED' WHERE id = $1`, [id]);
      if (r.status === 'READY' && r.copy_id) await this.chuyenBanSachDangGiu(c, r.copy_id);
      return { id, status: 'CANCELLED' };
    });
  }

  /**
   * Khi một bản sách được trả hoặc thôi giữ: nếu có người chờ tại cơ sở đó thì giữ cho người đầu hàng đợi
   * (READY, hạn lấy RESERVATION_HOLD_DAYS ngày) và báo cho họ. Trả về lượt đặt được giữ hoặc null.
   */
  async giuChoNguoiKeTiep(c: PoolClient, copyId: string, titleId: string, campusId: string) {
    const next = await this.db.one(
      `SELECT id, user_id FROM reservation WHERE title_id = $1 AND pickup_campus_id = $2 AND status = 'WAITING'
       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [titleId, campusId],
      c,
    );
    if (!next) return null;
    await c.query(
      `UPDATE reservation SET status = 'READY', copy_id = $2, hold_until = now() + make_interval(days => $3) WHERE id = $1`,
      [next.id, copyId, this.cfg.rules.reservationHoldDays],
    );
    await c.query(`UPDATE copy SET status = 'ON_HOLD' WHERE id = $1`, [copyId]);
    const ins = await c.query(
      `INSERT INTO notification_log (user_id, kind, ref_id) VALUES ($1, 'RESERVED_READY', $2) ON CONFLICT DO NOTHING`,
      [next.user_id, next.id],
    );
    if (ins.rowCount) {
      await this.thongBao.gui({ userId: next.user_id, kind: 'RESERVED_READY', title: 'Sách bạn đặt đã có', body: 'Mời bạn đến thư viện nhận sách', data: { reservation_id: next.id } });
    }
    return next;
  }

  /** Bản sách đang giữ bị bỏ (hủy/hết hạn): chuyển cho người kế tiếp hoặc trả về kệ */
  async chuyenBanSachDangGiu(c: PoolClient, copyId: string) {
    const copy = await this.db.one('SELECT id, title_id, campus_id FROM copy WHERE id = $1 FOR UPDATE', [copyId], c);
    const giu = await this.giuChoNguoiKeTiep(c, copy.id, copy.title_id, copy.campus_id);
    if (!giu) await c.query(`UPDATE copy SET status = 'AVAILABLE' WHERE id = $1 AND status = 'ON_HOLD'`, [copyId]);
  }

  /** Job: lượt READY quá hạn lấy sách → EXPIRED */
  async xuLyHetHanGiu(): Promise<number> {
    const ds = await this.db.many(`SELECT id FROM reservation WHERE status = 'READY' AND hold_until < now()`);
    for (const r of ds) {
      await this.db.tx(async (c) => {
        const row = await this.db.one(`SELECT * FROM reservation WHERE id = $1 AND status = 'READY' FOR UPDATE`, [r.id], c);
        if (!row) return;
        await c.query(`UPDATE reservation SET status = 'EXPIRED' WHERE id = $1`, [r.id]);
        if (row.copy_id) await this.chuyenBanSachDangGiu(c, row.copy_id);
      });
    }
    return ds.length;
  }
}
