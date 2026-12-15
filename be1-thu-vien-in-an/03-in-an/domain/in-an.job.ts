import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_CONFIG, AppConfig } from '../../src/chung/config';
import { Db } from '../../src/chung/db';
import { LenhInService } from './lenh-in.service';
import { TepInService } from './tep-in.service';

/** Các job định kỳ của mảng in ấn. Chỉ một máy chủ chạy mỗi job (advisory lock). */
@Injectable()
export class InAnJob {
  private readonly log = new Logger('InAnJob');

  constructor(
    private readonly db: Db,
    private readonly lenh: LenhInService,
    private readonly tep: TepInService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** SQ-06: mỗi 5 phút hủy lệnh quá hạn và nhả tiền; gọi lại các lần trừ/nhả tiền chưa xong */
  @Cron('*/5 * * * *', { name: 'het-han-lenh-in' })
  async moi5Phut() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('het-han-lenh-in', async () => {
      const n = await this.lenh.xuLyHetHan();
      if (n) this.log.log(`Đã hủy ${n} lệnh in quá hạn`);
      await this.lenh.quyetToanTon();
    });
  }

  /** Mỗi phút: xử lý lại file kẹt, xóa file hết hạn lưu */
  @Cron('* * * * *', { name: 'don-file-in' })
  async moiPhut() {
    if (!this.cfg.schedulerEnabled) return;
    await this.db.withJobLock('don-file-in', async () => {
      await this.tep.xuLyTon();
      await this.tep.donDep();
    });
  }
}
