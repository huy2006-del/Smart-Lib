import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { congNgay, ngayVN, toYmd } from '../../src/chung/thoi-gian';
import { DichVuThongBao } from '../../src/chung/thong-bao';
import { ThuVienRepo } from '../data/thu-vien.repo';
import { DatTruocService } from './dat-truoc.service';
import { tinhPhatTre } from './quy-tac-muon';

/** SQ-11: nhắc hạn 3 ngày, 1 ngày, báo quá hạn; cập nhật phạt theo ngày. Chạy 7:00 giờ VN. */
@Injectable()
export class NhacHanJob {
  private readonly log = new Logger('NhacHan');

  constructor(
    private readonly db: Db,
    private readonly repo: ThuVienRepo,
    private readonly thongBao: DichVuThongBao,
    private readonly datTruoc: DatTruocService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Cron('0 0 * * *', { name: 'nhac-han', timeZone: 'Asia/Ho_Chi_Minh' })
  async hangNgay() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('nhac-han', async () => {
      const r = await this.chay();
      this.log.log(`Đã gửi ${r.sent} nhắc hạn, cập nhật ${r.finesUpdated} khoản phạt`);
    });
  }

  @Cron('*/15 * * * *', { name: 'het-han-giu-sach' })
  async hetHanGiu() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('het-han-giu-sach', async () => {
      await this.datTruoc.xuLyHetHanGiu();
    });
  }

  /** Tách khỏi cron để test gọi trực tiếp với ngày giả định */
  async chay(homNay: string = ngayVN()) {
    let sent = 0;
    const nhac: [string, string, string][] = [
      ['DUE_3D', congNgay(homNay, 3), 'Bạn có sách đến hạn trả sau 3 ngày'],
      ['DUE_1D', congNgay(homNay, 1), 'Bạn có sách đến hạn trả vào ngày mai'],
    ];
    for (const [kind, ngay, title] of nhac) {
      const ds = await this.db.many(`SELECT id, user_id FROM loan WHERE returned_at IS NULL AND due_date = $1`, [ngay]);
      for (const l of ds) sent += await this.gui(l.user_id, kind, l.id, title, 'Mở app để xem hoặc gia hạn');
    }
    const quaHan = await this.db.many(
      `SELECT l.id, l.user_id, l.due_date, p.fine_per_day FROM loan l JOIN loan_policy p ON p.id = l.policy_id
       WHERE l.returned_at IS NULL AND l.due_date < $1`,
      [homNay],
    );
    let finesUpdated = 0;
    for (const l of quaHan) {
      sent += await this.gui(l.user_id, 'OVERDUE', l.id, 'Bạn có sách đã quá hạn trả', 'Vui lòng trả sách sớm để tránh phát sinh thêm phí');
      const { soTien } = tinhPhatTre(toYmd(l.due_date), homNay, l.fine_per_day);
      finesUpdated += await this.repo.ghiPhatTre(this.db.pool, l.id, l.user_id, soTien);
    }
    return { sent, finesUpdated };
  }

  /** Nội dung chung, không ghi tên sách (BRD 10.1). Chống gửi trùng bằng notification_log. */
  private async gui(userId: string, kind: string, refId: string, title: string, body: string) {
    const n = await this.db.exec(
      `INSERT INTO notification_log (user_id, kind, ref_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [userId, kind, refId],
    );
    if (!n) return 0;
    await this.thongBao.gui({ userId, kind, title, body, data: { loan_id: refId } });
    return 1;
  }
}
