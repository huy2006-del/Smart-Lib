import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { AppError, khongTimThay } from '../../src/chung/loi';
import { KHO_FILE, KhoFile } from '../../src/chung/luu-tru/kho-file';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';
import { LOAI_CHO_PHEP, LoiXuLyTep, xuLyTep } from './xu-ly-tep';

/** File chưa gửi lệnh thì tự xóa sau thời gian này */
const FILE_TTL_GIO = 24;

/**
 * UC-11: một cổng tải file duy nhất cho cả 3 FE (SQ-03). Client PUT thẳng lên kho S3 bằng URL tạm,
 * BE 1 không nhận nội dung file qua API. Chỉ chủ sở hữu xem được; thủ thư không xem nội dung.
 */
@Injectable()
export class TepInService {
  private readonly log = new Logger('TepIn');

  constructor(
    private readonly db: Db,
    @Inject(KHO_FILE) private readonly kho: KhoFile,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async khoiTao(u: AuthUser, d: { original_name: string; content_type: string; size_bytes: number; source?: string }) {
    if (!LOAI_CHO_PHEP[d.content_type]) {
      throw new AppError(422, 'FILE_TYPE_NOT_SUPPORTED', 'Chỉ hỗ trợ PDF, Word (doc, docx), ảnh JPG/PNG');
    }
    const max = this.cfg.fileProcessing.maxUploadMb * 1024 * 1024;
    if (d.size_bytes > max) throw new AppError(422, 'FILE_TOO_LARGE', `File tối đa ${this.cfg.fileProcessing.maxUploadMb} MB`);
    const now = new Date();
    const key = `enc/${now.toISOString().slice(0, 10).replace(/-/g, '/')}/${randomUUID()}`;
    const f = await this.db.one(
      `INSERT INTO print_file (owner_id, storage_key, original_name, content_type, size_bytes, source, delete_after)
       VALUES ($1,$2,$3,$4,$5,COALESCE($6,'UPLOAD'), now() + make_interval(hours => $7)) RETURNING id, status, delete_after`,
      [u.id, key, d.original_name.slice(0, 300), d.content_type, d.size_bytes, d.source ?? null, FILE_TTL_GIO],
    );
    const uploadUrl = await this.kho.urlTaiLen(key, d.content_type, 900);
    return { file_id: f.id, upload_url: uploadUrl, upload_method: 'PUT', upload_headers: { 'Content-Type': d.content_type }, delete_after: f.delete_after };
  }

  async cuaChu(u: AuthUser, id: string) {
    const f = await this.db.one('SELECT * FROM print_file WHERE id = $1', [id]);
    // Truy cập file người khác bằng cách sửa đường dẫn → 404 (BRD 10.3)
    if (!f || f.owner_id !== u.id || f.deleted_at) throw khongTimThay('file');
    return f;
  }

  async chiTiet(u: AuthUser, id: string) {
    const f = await this.cuaChu(u, id);
    return {
      id: f.id, original_name: f.original_name, content_type: f.content_type, size_bytes: f.size_bytes, source: f.source,
      status: f.status, page_count: f.page_count, scan_status: f.scan_status, reject_reason: f.reject_reason, delete_after: f.delete_after,
    };
  }

  /** Client báo đã tải xong → đưa vào xử lý */
  async hoanTat(u: AuthUser, id: string) {
    const f = await this.cuaChu(u, id);
    if (f.status !== 'UPLOADING') return this.chiTiet(u, id);
    await this.db.exec(`UPDATE print_file SET status = 'PROCESSING' WHERE id = $1 AND status = 'UPLOADING'`, [id]);
    // Xử lý nền; job định kỳ quét lại file PROCESSING nếu máy chủ khởi động lại giữa chừng
    setImmediate(() => this.xuLy(id).catch((e) => this.log.error(`Xử lý file ${id} lỗi: ${e.message}`)));
    return this.chiTiet(u, id);
  }

  /** Bản tải PDF xem trước cho chủ file */
  async xemTruoc(u: AuthUser, id: string) {
    const f = await this.cuaChu(u, id);
    if (f.status !== 'READY') throw new AppError(409, 'FILE_NOT_READY', 'File chưa xử lý xong');
    return { url: await this.kho.urlTaiVe(f.pdf_storage_key, 300), expires_in: 300 };
  }

  async xuLy(id: string) {
    const f = await this.db.one(`SELECT * FROM print_file WHERE id = $1 AND status = 'PROCESSING'`, [id]);
    if (!f) return;
    const buf = await this.kho.doc(f.storage_key);
    if (!buf) return this.tuChoi(f, 'FILE_NOT_UPLOADED');
    if (buf.length > this.cfg.fileProcessing.maxUploadMb * 1024 * 1024) return this.tuChoi(f, 'FILE_TOO_LARGE');
    try {
      const r = await xuLyTep(buf, f.content_type, {
        clamavHost: this.cfg.fileProcessing.clamavHost,
        clamavPort: this.cfg.fileProcessing.clamavPort,
        sofficeBin: this.cfg.fileProcessing.sofficeBin,
        log: this.log,
      });
      const pdfKey = f.content_type === 'application/pdf' ? f.storage_key : `${f.storage_key}.pdf`;
      if (pdfKey !== f.storage_key) await this.kho.ghi(pdfKey, r.pdf, 'application/pdf');
      await this.db.exec(
        `UPDATE print_file SET status = 'READY', pdf_storage_key = $2, page_count = $3, scan_status = $4 WHERE id = $1 AND status = 'PROCESSING'`,
        [id, pdfKey, r.pageCount, r.scan],
      );
    } catch (e) {
      if (e instanceof LoiXuLyTep) return this.tuChoi(f, e.reason);
      throw e;
    }
  }

  private async tuChoi(f: any, reason: string) {
    await this.db.exec(
      `UPDATE print_file SET status = 'REJECTED', reject_reason = $2, scan_status = CASE WHEN $2 = 'INFECTED' THEN 'INFECTED' ELSE scan_status END,
       delete_after = now() WHERE id = $1`,
      [f.id, reason],
    );
    // File có virus hoặc không hỗ trợ: xóa ngay
    await this.xoaVatLy(f);
  }

  async xoaVatLy(f: { id: string; storage_key: string; pdf_storage_key: string | null }) {
    await this.kho.xoa(f.storage_key).catch(() => undefined);
    if (f.pdf_storage_key && f.pdf_storage_key !== f.storage_key) await this.kho.xoa(f.pdf_storage_key).catch(() => undefined);
    await this.db.exec(`UPDATE print_file SET deleted_at = now(), status = CASE WHEN status = 'REJECTED' THEN status ELSE 'DELETED' END WHERE id = $1`, [f.id]);
  }

  /** Job: xóa file đã quá hạn lưu (in xong, hết hạn lệnh, bỏ dở). Không xóa file của lệnh đang chờ/đang in. */
  async donDep(): Promise<number> {
    const ds = await this.db.many(
      `SELECT f.id, f.storage_key, f.pdf_storage_key FROM print_file f
       WHERE f.deleted_at IS NULL AND f.delete_after < now()
         AND NOT EXISTS (SELECT 1 FROM print_job j WHERE j.file_id = f.id AND j.status IN ('PENDING_HOLD','HELD','HOLD_FAILED','RELEASED','PRINTING'))
       LIMIT 500`,
    );
    for (const f of ds) await this.xoaVatLy(f);
    return ds.length;
  }

  /** Job: xử lý lại file kẹt ở PROCESSING */
  async xuLyTon(): Promise<void> {
    const ds = await this.db.many(`SELECT id FROM print_file WHERE status = 'PROCESSING' AND created_at < now() - interval '2 minutes' LIMIT 20`);
    for (const f of ds) await this.xuLy(f.id).catch((e) => this.log.error(e.message));
  }
}
