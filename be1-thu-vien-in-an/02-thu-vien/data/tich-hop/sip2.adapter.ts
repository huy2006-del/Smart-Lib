import { Logger } from '@nestjs/common';
import { Socket } from 'net';
import { BangMa, BanTin, banTin, CauHinhSip2, docBanTin, docHanTra, dongGoi, kiemTraChecksum, truong } from './sip2';
import { KetQuaLuuThong, ThongTinBanDocNgoai, ThongTinBanSachNgoai, ThuVienNgoai, ThuVienNgoaiLoi } from './thu-vien-ngoai';

export interface CauHinhKetNoiSip2 extends CauHinhSip2 {
  host: string;
  port: number;
  timeoutMs: number;
  encoding?: BangMa;
}

/**
 * Kết nối SIP2 qua TCP. Mỗi thao tác mở một kết nối, đăng nhập (93) nếu có tài khoản, gửi một bản tin, đóng.
 * Đủ cho tải tự mượn/trả của một cơ sở; khi mở 5 cơ sở có thể đổi sang giữ kết nối (pool).
 * SIP2 không mã hóa: chạy trong VPN/mạng nội bộ hoặc qua stunnel tới máy chủ phần mềm thư viện.
 */
export class Sip2Adapter implements ThuVienNgoai {
  readonly mode = 'SIP2' as const;
  private readonly log = new Logger('Sip2');
  private seq = 0;

  constructor(private readonly c: CauHinhKetNoiSip2) {}

  private guiNhieu(bodies: string[]): Promise<BanTin[]> {
    return new Promise((resolve, reject) => {
      const sock = new Socket();
      const out: BanTin[] = [];
      const enc = this.c.encoding ?? 'utf8';
      let buf: Buffer = Buffer.alloc(0);
      let i = 0;
      const xong = (e?: Error) => {
        sock.destroy();
        e ? reject(e) : resolve(out);
      };
      const gui = () => sock.write(Buffer.from(dongGoi(bodies[i], this.seq++, enc) + '\r', enc));
      sock.setTimeout(this.c.timeoutMs, () => xong(new ThuVienNgoaiLoi('SIP2 quá thời gian chờ')));
      sock.on('error', (e) => xong(new ThuVienNgoaiLoi(`SIP2 lỗi kết nối: ${e.message}`)));
      sock.on('data', (d) => {
        // Ghép theo byte rồi mới giải mã, tránh cắt đôi ký tự UTF-8 giữa hai gói TCP
        buf = Buffer.concat([buf, typeof d === 'string' ? Buffer.from(d, enc) : d]);
        let k: number;
        while ((k = buf.indexOf(13)) >= 0) {
          const raw = buf.subarray(0, k).toString(enc);
          buf = buf.subarray(k + 1);
          if (!kiemTraChecksum(raw, enc)) return xong(new ThuVienNgoaiLoi('SIP2 sai checksum'));
          out.push(docBanTin(raw));
          i++;
          if (i >= bodies.length) return xong();
          gui();
        }
      });
      sock.connect(this.c.port, this.c.host, gui);
    });
  }

  /** Gửi một bản tin (kèm đăng nhập nếu cấu hình), trả bản tin trả lời cuối */
  private async gui(body: string): Promise<BanTin> {
    const ds = this.c.user ? [banTin.dangNhap(this.c), body] : [body];
    const res = await this.guiNhieu(ds);
    if (this.c.user && res[0].fixed !== '1') throw new ThuVienNgoaiLoi('SIP2 đăng nhập thất bại');
    return res[res.length - 1];
  }

  async muon(patron: string, item: string): Promise<KetQuaLuuThong> {
    const r = await this.gui(banTin.muon(this.c, patron, item));
    return { ok: r.fixed[0] === '1', dueDate: docHanTra(truong(r, 'AH')), titleName: truong(r, 'AJ'), message: truong(r, 'AF') };
  }

  async tra(item: string): Promise<KetQuaLuuThong> {
    const r = await this.gui(banTin.tra(this.c, item));
    return { ok: r.fixed[0] === '1', titleName: truong(r, 'AJ'), message: truong(r, 'AF') };
  }

  async giaHan(patron: string, item: string): Promise<KetQuaLuuThong> {
    const r = await this.gui(banTin.giaHan(this.c, patron, item));
    return { ok: r.fixed[0] === '1', dueDate: docHanTra(truong(r, 'AH')), titleName: truong(r, 'AJ'), message: truong(r, 'AF') };
  }

  async banSach(item: string): Promise<ThongTinBanSachNgoai> {
    const r = await this.gui(banTin.banSach(this.c, item));
    const title = truong(r, 'AJ');
    // 01 = khác, 13 = mất/không rõ. Không có tên sách coi như không tìm thấy
    return { found: !!title, titleName: title, circulationStatus: r.fixed.slice(0, 2), dueDate: docHanTra(truong(r, 'AH')) };
  }

  async banDoc(patron: string): Promise<ThongTinBanDocNgoai> {
    const r = await this.gui(banTin.banDoc(this.c, patron));
    const status = r.fixed.slice(0, 14);
    const fee = Number((truong(r, 'BV') ?? '0').replace(',', '.'));
    return {
      valid: truong(r, 'BL') !== 'N',
      blocked: status[0] === 'Y',
      feeAmount: Number.isFinite(fee) ? Math.round(fee) : 0,
      message: truong(r, 'AF'),
    };
  }

  async ghiNhanTraPhi(patron: string, amount: number, txnId: string): Promise<KetQuaLuuThong> {
    const r = await this.gui(banTin.traPhi(this.c, patron, amount, txnId));
    return { ok: r.fixed[0] === 'Y' || r.fixed[0] === '1', message: truong(r, 'AF') };
  }
}
