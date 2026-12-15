import { Inject, Injectable } from '@nestjs/common';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { Db } from '../../src/chung/db';
import { AppError, khongCoQuyen, khongTimThay } from '../../src/chung/loi';
import { AuthUser, coQuyenCoSo } from '../../src/chung/xac-thuc/nguoi-dung';

export interface DauSachNhap {
  isbn?: string;
  name: string;
  authors?: string;
  publisher?: string;
  pub_year?: number;
  subject?: string;
  material_type?: 'BOOK' | 'THESIS' | 'RARE';
  copies?: { barcode: string; campus_code: string; shelf_code?: string }[];
}

/** UC-04 tra cứu, UC-30 nhập đầu sách/bản sách/mã vạch. */
@Injectable()
export class DanhMucService {
  constructor(
    private readonly db: Db,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
  ) {}

  /** Tìm theo tên, tác giả, ISBN, chủ đề; kèm số bản còn sẵn theo cơ sở */
  async tim(q: string, campusId: string | undefined, page: number, size: number) {
    const params: unknown[] = [];
    let where = 'TRUE';
    if (q) {
      params.push(q);
      // Kết hợp full-text (tsvector) và ILIKE cho tiếng Việt có dấu, tìm theo cụm từ
      where = `(t.search_vector @@ plainto_tsquery('simple', $1) OR t.name ILIKE '%' || $1 || '%' OR t.authors ILIKE '%' || $1 || '%' OR t.isbn = $1)`;
    }
    params.push(campusId ?? null, size, (page - 1) * size);
    const n = params.length;
    const rows = await this.db.many(
      `SELECT t.id, t.isbn, t.name, t.authors, t.publisher, t.pub_year, t.subject, t.material_type,
              count(c.id) FILTER (WHERE c.status <> 'LOST' AND ($${n - 2}::uuid IS NULL OR c.campus_id = $${n - 2})) AS total_copies,
              count(c.id) FILTER (WHERE c.status = 'AVAILABLE' AND ($${n - 2}::uuid IS NULL OR c.campus_id = $${n - 2})) AS available_copies,
              count(*) OVER() AS total_count
       FROM title t LEFT JOIN copy c ON c.title_id = t.id
       WHERE ${where}
       GROUP BY t.id ORDER BY t.name LIMIT $${n - 1} OFFSET $${n}`,
      params,
    );
    return { items: rows.map(({ total_count, ...r }) => r), total: rows[0]?.total_count ?? 0, page, size };
  }

  async chiTiet(titleId: string) {
    const t = await this.db.one('SELECT id, isbn, name, authors, publisher, pub_year, subject, material_type FROM title WHERE id = $1', [titleId]);
    if (!t) throw khongTimThay('đầu sách');
    const tonKho = await this.db.many(
      `SELECT cp.id AS campus_id, cp.code, cp.name,
              count(c.id) FILTER (WHERE c.status <> 'LOST') AS total,
              count(c.id) FILTER (WHERE c.status = 'AVAILABLE') AS available,
              min(l.due_date) FILTER (WHERE l.returned_at IS NULL) AS earliest_due
       FROM copy c JOIN campus cp ON cp.id = c.campus_id LEFT JOIN loan l ON l.copy_id = c.id AND l.returned_at IS NULL
       WHERE c.title_id = $1 GROUP BY cp.id ORDER BY cp.code`,
      [titleId],
    );
    const ke = await this.db.many(
      `SELECT c.campus_id, c.shelf_code, c.status FROM copy c WHERE c.title_id = $1 AND c.status <> 'LOST' ORDER BY c.campus_id, c.shelf_code`,
      [titleId],
    );
    const dangCho = await this.db.one(`SELECT count(*) AS n FROM reservation WHERE title_id = $1 AND status = 'WAITING'`, [titleId]);
    return { ...t, availability: tonKho, shelves: ke, waiting_reservations: dangCho.n };
  }

  async taoDauSach(staff: AuthUser, d: DauSachNhap, ip?: string) {
    const t = await this.db.one(
      `INSERT INTO title (isbn, name, authors, publisher, pub_year, subject, material_type)
       VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,'BOOK')) RETURNING *`,
      [d.isbn ?? null, d.name, d.authors ?? null, d.publisher ?? null, d.pub_year ?? null, d.subject ?? null, d.material_type ?? null],
    );
    await this.be2.ghiAudit({ actorId: staff.id, action: 'TITLE_CREATE', targetType: 'TITLE', targetId: t.id, after: t, ip });
    return t;
  }

  async suaDauSach(staff: AuthUser, id: string, d: Partial<DauSachNhap>, ip?: string) {
    const before = await this.db.one('SELECT * FROM title WHERE id = $1', [id]);
    if (!before) throw khongTimThay('đầu sách');
    const cols = ['isbn', 'name', 'authors', 'publisher', 'pub_year', 'subject', 'material_type'] as const;
    const keys = cols.filter((k) => (d as any)[k] !== undefined);
    if (!keys.length) return before;
    const after = await this.db.one(
      `UPDATE title SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...keys.map((k) => (d as any)[k])],
    );
    await this.be2.ghiAudit({ actorId: staff.id, action: 'TITLE_UPDATE', targetType: 'TITLE', targetId: id, before, after, ip });
    return after;
  }

  async taoBanSach(staff: AuthUser, d: { title_id: string; barcode: string; campus_id: string; shelf_code?: string }, ip?: string) {
    if (!coQuyenCoSo(staff, d.campus_id)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    const dup = await this.db.one('SELECT id FROM copy WHERE barcode = $1', [d.barcode]);
    if (dup) throw new AppError(409, 'BARCODE_EXISTS', 'Mã vạch đã tồn tại, mỗi bản sách phải có mã vạch riêng');
    const r = await this.db.one(
      `INSERT INTO copy (title_id, barcode, campus_id, shelf_code) VALUES ($1,$2,$3,$4) RETURNING *`,
      [d.title_id, d.barcode, d.campus_id, d.shelf_code ?? null],
    );
    await this.be2.ghiAudit({ actorId: staff.id, action: 'COPY_CREATE', targetType: 'COPY', targetId: r.id, after: r, ip });
    return r;
  }

  async chuyenKe(staff: AuthUser, copyId: string, shelfCode: string) {
    const c = await this.db.one('SELECT * FROM copy WHERE id = $1', [copyId]);
    if (!c) throw khongTimThay('bản sách');
    if (!coQuyenCoSo(staff, c.campus_id)) throw khongCoQuyen('Bạn không phụ trách cơ sở này');
    return this.db.one('UPDATE copy SET shelf_code = $2 WHERE id = $1 RETURNING *', [copyId, shelfCode]);
  }

  /**
   * Nhập hàng loạt từ dữ liệu chuyển đổi (BRD 4.2: kiểm tra chất lượng dữ liệu trước khi chạy thật).
   * dryRun = true chỉ trả báo cáo lỗi: mã vạch trùng trong file, trùng trong DB, mã cơ sở sai, thiếu tên.
   */
  async nhapHangLoat(staff: AuthUser, items: DauSachNhap[], dryRun: boolean, ip?: string) {
    const campuses = new Map<string, string>((await this.db.many('SELECT id, code FROM campus')).map((c) => [c.code, c.id]));
    const allBarcodes = items.flatMap((t) => (t.copies ?? []).map((c) => c.barcode));
    const inDb = new Set<string>(
      (await this.db.many('SELECT barcode FROM copy WHERE barcode = ANY($1)', [allBarcodes])).map((r) => r.barcode),
    );
    const seen = new Set<string>();
    const errors: { index: number; barcode?: string; error: string }[] = [];
    items.forEach((t, i) => {
      if (!t.name?.trim()) errors.push({ index: i, error: 'MISSING_NAME' });
      for (const c of t.copies ?? []) {
        if (!c.barcode?.trim()) errors.push({ index: i, error: 'MISSING_BARCODE' });
        else if (seen.has(c.barcode)) errors.push({ index: i, barcode: c.barcode, error: 'DUPLICATE_IN_FILE' });
        else if (inDb.has(c.barcode)) errors.push({ index: i, barcode: c.barcode, error: 'BARCODE_EXISTS' });
        seen.add(c.barcode);
        if (!campuses.has(c.campus_code)) errors.push({ index: i, barcode: c.barcode, error: 'UNKNOWN_CAMPUS' });
        else if (!coQuyenCoSo(staff, campuses.get(c.campus_code)!)) errors.push({ index: i, barcode: c.barcode, error: 'CAMPUS_NOT_IN_SCOPE' });
      }
    });
    const report = { titles: items.length, copies: allBarcodes.length, errors, imported: false };
    if (dryRun || errors.length) return report;
    await this.db.tx(async (c) => {
      for (const t of items) {
        const row = await this.db.one(
          `INSERT INTO title (isbn, name, authors, publisher, pub_year, subject, material_type) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,'BOOK')) RETURNING id`,
          [t.isbn ?? null, t.name, t.authors ?? null, t.publisher ?? null, t.pub_year ?? null, t.subject ?? null, t.material_type ?? null],
          c,
        );
        for (const cp of t.copies ?? []) {
          await c.query('INSERT INTO copy (title_id, barcode, campus_id, shelf_code) VALUES ($1,$2,$3,$4)', [row.id, cp.barcode, campuses.get(cp.campus_code), cp.shelf_code ?? null]);
        }
      }
    });
    await this.be2.ghiAudit({ actorId: staff.id, action: 'CATALOG_IMPORT', targetType: 'CATALOG', targetId: `${items.length} titles`, after: { titles: items.length, copies: allBarcodes.length }, ip });
    return { ...report, imported: true };
  }
}
