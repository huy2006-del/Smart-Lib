import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db, Queryable } from '../../src/chung/db';
import { thangVN } from '../../src/chung/thoi-gian';

/**
 * Tờ in miễn phí hằng tháng (BRD 5.2): mặc định 3 tờ/tháng dương lịch giờ VN, cho sinh viên,
 * A4 đen trắng. Không cộng dồn. Bộ đếm theo cặp (bạn đọc, tháng).
 */
@Injectable()
export class MienPhiService {
  constructor(
    private readonly db: Db,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  duocHuong(userGroup: string) {
    return this.cfg.rules.freeSheetsGroups.includes(userGroup);
  }

  /** Tùy chọn in có thuộc ưu đãi không (mặc định chỉ A4 đen trắng, BRD 16 còn mở) */
  tuyChonHopLe(paperSize: string, color: string) {
    return !this.cfg.rules.freeSheetsOnlyA4Bw || (paperSize === 'A4' && color === 'BW');
  }

  /** Lấy (tạo nếu chưa có) bộ đếm của tháng; forUpdate để giữ/nhả an toàn khi gửi lệnh song song */
  async boDem(userId: string, userGroup: string, month = thangVN(), q: Queryable = this.db.pool, forUpdate = false) {
    const granted = this.duocHuong(userGroup) ? this.cfg.rules.freeSheetsPerMonth : 0;
    await this.db.exec(
      `INSERT INTO free_quota (user_id, year_month, granted) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [userId, month, granted],
      q,
    );
    const r = (await this.db.one<{ year_month: string; granted: number; used: number; held: number }>(
      `SELECT year_month, granted, used, held FROM free_quota WHERE user_id = $1 AND year_month = $2 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [userId, month],
      q,
    ))!;
    return { ...r, remaining: Math.max(0, r.granted - r.used - r.held) };
  }

  giu(q: Queryable, userId: string, month: string, n: number) {
    return this.db.exec(
      `UPDATE free_quota SET held = held + $3 WHERE user_id = $1 AND year_month = $2 AND granted - used - held >= $3`,
      [userId, month, n],
      q,
    );
  }

  /** Kết thúc lệnh: dùng thật `used`, nhả toàn bộ phần đã giữ */
  chot(q: Queryable, userId: string, month: string, held: number, used: number) {
    return this.db.exec(
      `UPDATE free_quota SET held = GREATEST(held - $3, 0), used = used + $4 WHERE user_id = $1 AND year_month = $2`,
      [userId, month, held, used],
      q,
    );
  }
}
