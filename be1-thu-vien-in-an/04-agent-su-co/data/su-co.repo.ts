import { Injectable } from '@nestjs/common';
import { Db, Queryable } from '../../src/chung/db';

export interface SuCoRow {
  id: string;
  scope: 'ALL' | 'CAMPUS';
  campus_id: string | null;
  source: 'WEB' | 'LOCAL_CODE';
  reason: string;
  per_user_sheet_limit: number;
  started_at: Date;
  auto_end_at: Date;
  ended_at: Date | null;
}

/** Tra cứu chế độ sự cố đang bật. Không phụ thuộc module khác để mảng in ấn dùng được. */
@Injectable()
export class SuCoRepo {
  constructor(private readonly db: Db) {}

  /** Đợt sự cố đang hiệu lực cho cơ sở (toàn hệ thống hoặc đúng cơ sở), mới nhất trước */
  dangBat(campusId: string, q?: Queryable) {
    return this.db.one<SuCoRow>(
      `SELECT * FROM incident_mode
       WHERE ended_at IS NULL AND auto_end_at > now() AND started_at <= now()
         AND (scope = 'ALL' OR campus_id = $1)
       ORDER BY started_at DESC LIMIT 1`,
      [campusId],
      q,
    );
  }

  /** Số tờ người này đã dùng (kể cả đang giữ) trong đợt sự cố */
  async daDung(incidentId: string, userId: string, q?: Queryable): Promise<number> {
    const r = await this.db.one<{ sheets_used: number }>(
      'SELECT sheets_used FROM incident_usage WHERE incident_id = $1 AND user_id = $2',
      [incidentId, userId],
      q,
    );
    return r?.sheets_used ?? 0;
  }

  congDung(q: Queryable, incidentId: string, userId: string, sheets: number, originalValue = 0) {
    return this.db.exec(
      `INSERT INTO incident_usage (incident_id, user_id, sheets_used, original_value) VALUES ($1,$2,GREATEST($3,0),GREATEST($4,0))
       ON CONFLICT (incident_id, user_id) DO UPDATE
         SET sheets_used = GREATEST(incident_usage.sheets_used + $3, 0), original_value = GREATEST(incident_usage.original_value + $4, 0)`,
      [incidentId, userId, sheets, originalValue],
      q,
    );
  }
}
