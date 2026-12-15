import { Inject, Injectable, Logger } from '@nestjs/common';
import { BE2_CLIENT, Be2Client, Be2Error, MayIn } from '../../src/chung/be2/be2.client';
import { Db } from '../../src/chung/db';
import { AppError } from '../../src/chung/loi';
import { KHO_FILE, KhoFile } from '../../src/chung/luu-tru/kho-file';
import { AuthUser } from '../../src/chung/xac-thuc/nguoi-dung';
import { kiemTraMangThuVien } from '../../src/chung/mang-thu-vien';
import { LenhInService } from '../../03-in-an/domain/lenh-in.service';

/** Tiền tố nội dung QR cố định dán trên máy in */
export const QR_MAY_IN_PREFIX = 'SLP1.';

export interface KetQuaNha {
  printer: { id: string; name: string };
  released: { id: string; code: string; sheets: number }[];
  skipped: { id: string; code: string; reason: string }[];
}

/**
 * UC-14, SQ-04 (v1.1): nhả lệnh bằng QR cố định trên máy in.
 * Máy photocopy thường không có camera hay đầu đọc thẻ, nên đảo chiều: sinh viên dùng app quét mã dán trên máy,
 * BE 1 nhả các lệnh đã trả tiền của người đó tại cơ sở của máy, rồi nhờ BE 2 đẩy lệnh xuống agent của máy.
 *
 * Chống nhả từ xa (chụp QR mang về): chỉ nhận yêu cầu từ mạng thư viện của cơ sở (campus.self_service_networks).
 * Rủi ro còn lại được chấp nhận: người đứng cạnh máy có thể lấy bản in nếu chủ lệnh rời đi.
 */
@Injectable()
export class NhaLenhService {
  private readonly log = new Logger('NhaLenh');

  constructor(
    private readonly db: Db,
    private readonly lenh: LenhInService,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
    @Inject(KHO_FILE) private readonly kho: KhoFile,
  ) {}

  async nhaTaiMay(u: AuthUser, printerQr: string, jobIds: string[] | undefined, ip: string): Promise<KetQuaNha> {
    if (!printerQr.startsWith(QR_MAY_IN_PREFIX)) throw new AppError(422, 'PRINTER_QR_INVALID', 'Mã QR không phải mã máy in của thư viện');
    let may: MayIn | null;
    try {
      may = await this.be2.traCuuMayIn(printerQr);
    } catch {
      throw new AppError(503, 'PRINTER_GATEWAY_UNAVAILABLE', 'Chưa kết nối được máy in, vui lòng thử lại hoặc báo thủ thư');
    }
    if (!may) throw new AppError(404, 'PRINTER_NOT_FOUND', 'Không tìm thấy máy in này');
    await kiemTraMangThuVien(this.db, may.campusId, ip);
    if (may.status !== 'READY' && may.status !== 'BUSY') throw new AppError(409, 'PRINTER_UNAVAILABLE', 'Máy in đang không sẵn sàng, hãy chọn máy khác');

    const user = await this.db.one('SELECT status FROM app_user WHERE id = $1', [u.id]);
    if (!user || user.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không được phép in');

    const jobs = await this.db.many(
      `SELECT j.*, f.pdf_storage_key FROM print_job j JOIN print_file f ON f.id = j.file_id
       WHERE j.user_id = $1 AND j.campus_id = $2 AND j.status = 'HELD' AND j.expires_at > now()
         AND ($3::uuid[] IS NULL OR j.id = ANY($3)) ORDER BY j.created_at`,
      [u.id, may.campusId, jobIds?.length ? jobIds : null],
    );
    if (!jobs.length) throw new AppError(404, 'NO_JOB_TO_RELEASE', 'Bạn không có lệnh in đã thanh toán tại cơ sở của máy này');

    const out: KetQuaNha = { printer: { id: may.printerId, name: may.name }, released: [], skipped: [] };
    for (const j of jobs) {
      if (j.color === 'COLOR' && !may.supportsColor) {
        out.skipped.push({ id: j.id, code: j.code, reason: 'PRINTER_NO_COLOR' });
        continue;
      }
      if (j.paper_size === 'A3' && !may.supportsA3) {
        out.skipped.push({ id: j.id, code: j.code, reason: 'PRINTER_NO_A3' });
        continue;
      }
      // HELD → RELEASED nguyên tử: chặn nhả hai lần
      const r = await this.db.one(
        `UPDATE print_job SET status = 'RELEASED', printer_id = $2, printer_name = $3, released_at = now()
         WHERE id = $1 AND status = 'HELD' RETURNING *`,
        [j.id, may.printerId, may.name],
      );
      if (!r) {
        out.skipped.push({ id: j.id, code: j.code, reason: 'JOB_NOT_RELEASABLE' });
        continue;
      }
      try {
        await this.be2.guiLenhToiMay({
          printerId: may.printerId, jobId: j.id, jobCode: j.code, sheets: j.sheets_planned,
          downloadUrl: await this.kho.urlTaiVe(j.pdf_storage_key, 300),
          options: { copies: j.copies, paper_size: j.paper_size, color: j.color, duplex: j.duplex, page_range: j.page_range },
          idempotencyKey: `${j.id}:dispatch:${may.printerId}`,
        });
        out.released.push({ id: j.id, code: j.code, sheets: j.sheets_planned });
      } catch (e) {
        // Agent không nhận: trả lệnh về HELD để quét lại hoặc chọn máy khác
        await this.db.exec(
          `UPDATE print_job SET status = 'HELD', printer_id = NULL, printer_name = NULL, released_at = NULL WHERE id = $1 AND status = 'RELEASED'`,
          [j.id],
        );
        this.log.warn(`Đẩy lệnh ${j.code} tới ${may.printerId} lỗi: ${(e as Error).message}`);
        out.skipped.push({ id: j.id, code: j.code, reason: e instanceof Be2Error ? e.code : 'DISPATCH_FAILED' });
      }
    }
    if (!out.released.length) {
      throw new AppError(409, 'NOTHING_RELEASED', 'Không nhả được lệnh nào tới máy này', { skipped: out.skipped });
    }
    return out;
  }
}
