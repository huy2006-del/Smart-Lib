import { Injectable } from '@nestjs/common';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen } from '../../src/chung/loi';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';
import { NguoiDungRepo } from '../../01-dinh-danh-phan-quyen/data/nguoi-dung.repo';
import { MuonTraService } from './muon-tra.service';

export interface GiaoDichOffline {
  client_txn_id: string;
  type: 'BORROW' | 'RETURN';
  reader?: string; // mã số SV hoặc mã thẻ (bắt buộc với BORROW)
  barcode: string;
  occurred_at: string;
}

export type KetQuaOffline =
  | { client_txn_id: string; result: 'APPLIED'; loan_id: string; fine_amount?: number }
  | { client_txn_id: string; result: 'DUPLICATE' }
  | { client_txn_id: string; result: 'CONFLICT'; reason: string; message: string };

/**
 * SQ-09: web quản trị ghi tạm giao dịch khi mất mạng, có mạng lại thì gửi cả lô.
 * Mỗi giao dịch có client_txn_id duy nhất; gửi lại không ghi hai lần.
 * Xung đột (sách đang có loan mở khác, bạn đọc bị khóa...) đưa vào offline_conflict chờ thủ thư xử lý tay.
 */
@Injectable()
export class DongBoOfflineService {
  constructor(
    private readonly db: Db,
    private readonly users: NguoiDungRepo,
    private readonly muonTra: MuonTraService,
  ) {}

  async dongBo(staff: AuthUser, campusId: string, ds: GiaoDichOffline[]): Promise<KetQuaOffline[]> {
    if (!coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    const sorted = [...ds].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
    const out: KetQuaOffline[] = [];
    for (const g of sorted) out.push(await this.motGiaoDich(staff, campusId, g));
    return out;
  }

  private async motGiaoDich(staff: AuthUser, campusId: string, g: GiaoDichOffline): Promise<KetQuaOffline> {
    const done = await this.db.one('SELECT 1 FROM offline_txn WHERE client_txn_id = $1', [g.client_txn_id]);
    if (done) return { client_txn_id: g.client_txn_id, result: 'DUPLICATE' };
    const at = new Date(g.occurred_at);
    if (isNaN(at.getTime()) || at.getTime() > Date.now() + 5 * 60_000) {
      return this.xungDot(staff, campusId, g, 'INVALID_TIME', 'Thời điểm giao dịch không hợp lệ');
    }
    try {
      return await this.db.tx(async (c) => {
        let r: KetQuaOffline;
        if (g.type === 'BORROW') {
          const reader = g.reader ? await this.users.theoMaSoHoacThe(g.reader, c) : null;
          if (!reader) throw new AppError(404, 'READER_NOT_FOUND', 'Không tìm thấy bạn đọc');
          if (reader.status !== 'ACTIVE') throw new AppError(422, 'ACCOUNT_INACTIVE', 'Bạn đọc đang bị khóa');
          const k = await this.muonTra.muonTrongTx(c, {
            userId: reader.id,
            barcode: g.barcode,
            campusId,
            channel: 'COUNTER_OFFLINE',
            handledBy: staff.id,
            clientTxnId: g.client_txn_id,
            at,
            boQuaDieuKien: true, // quầy đã giao sách, chỉ chặn khi xung đột dữ liệu
          });
          r = { client_txn_id: g.client_txn_id, result: 'APPLIED', loan_id: k.loan.id };
        } else {
          const k = await this.muonTra.traTrongTx(c, { barcode: g.barcode, campusId, at });
          r = { client_txn_id: g.client_txn_id, result: 'APPLIED', loan_id: k.loan_id, fine_amount: k.fine_amount };
        }
        await c.query(
          `INSERT INTO offline_txn (client_txn_id, campus_id, txn_type, result, detail) VALUES ($1,$2,$3,'APPLIED',$4)`,
          [g.client_txn_id, campusId, g.type, JSON.stringify(r)],
        );
        return r;
      });
    } catch (e) {
      if (e instanceof AppError) return this.xungDot(staff, campusId, g, e.code, e.message);
      if ((e as any)?.code === '23505') return this.xungDot(staff, campusId, g, 'COPY_ON_LOAN', 'Sách đang có lượt mượn mở khác');
      throw e;
    }
  }

  private async xungDot(staff: AuthUser, campusId: string, g: GiaoDichOffline, reason: string, message: string): Promise<KetQuaOffline> {
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO offline_conflict (client_txn_id, campus_id, payload, reason, submitted_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [g.client_txn_id, campusId, JSON.stringify(g), reason, staff.id],
      );
      await c.query(
        `INSERT INTO offline_txn (client_txn_id, campus_id, txn_type, result, detail) VALUES ($1,$2,$3,'CONFLICT',$4) ON CONFLICT DO NOTHING`,
        [g.client_txn_id, campusId, g.type, JSON.stringify({ reason, message })],
      );
    });
    return { client_txn_id: g.client_txn_id, result: 'CONFLICT', reason, message };
  }

  async dsXungDot(staff: AuthUser, campusId: string) {
    if (!coQuyenCoSo(staff, campusId)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    return this.db.many(`SELECT * FROM offline_conflict WHERE campus_id = $1 AND resolved_at IS NULL ORDER BY created_at`, [campusId]);
  }

  async giaiQuyet(staff: AuthUser, id: string, ghiChu: string) {
    const r = await this.db.one('SELECT * FROM offline_conflict WHERE id = $1', [id]);
    if (!r || !coQuyenCoSo(staff, r.campus_id)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy xung đột');
    return this.db.one(
      `UPDATE offline_conflict SET resolved_at = now(), resolved_by = $2, resolution = $3 WHERE id = $1 RETURNING *`,
      [id, staff.id, ghiChu],
    );
  }
}
