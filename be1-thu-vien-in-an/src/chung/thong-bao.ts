import { Injectable, Logger } from '@nestjs/common';

/**
 * Gửi thông báo đẩy (FCM / APNs). Nội dung chung, không chứa dữ liệu nhạy cảm (BRD 10.1),
 * ví dụ không ghi tên sách. Bản hiện tại chỉ ghi log; team gắn FCM sau.
 */
export interface ThongBaoDay {
  userId: string;
  kind: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

@Injectable()
export class DichVuThongBao {
  private readonly log = new Logger('ThongBao');
  readonly daGui: ThongBaoDay[] = [];

  async gui(tb: ThongBaoDay): Promise<void> {
    this.daGui.push(tb);
    if (this.daGui.length > 1000) this.daGui.shift();
    this.log.log(`[${tb.kind}] → ${tb.userId}: ${tb.title}`);
  }
}
