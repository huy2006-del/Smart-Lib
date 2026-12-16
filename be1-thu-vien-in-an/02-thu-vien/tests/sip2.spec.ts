import { createServer, Server } from 'net';
import { Sip2Adapter } from '../data/tich-hop/sip2.adapter';
import { banTin, checksum, docBanTin, docHanTra, dongGoi, kiemTraChecksum } from '../data/tich-hop/sip2';

describe('SIP2 – mã hóa bản tin', () => {
  it('checksum khớp ví dụ trong đặc tả 3M', () => {
    // Ví dụ SC Status trong tài liệu SIP2: "9900302.00AY1AZ" → FCA5
    expect(checksum('9900302.00AY1AZ')).toBe('FCA5');
    expect(dongGoi('9900302.00', 1)).toBe('9900302.00AY1AZFCA5');
    expect(kiemTraChecksum('9900302.00AY1AZFCA5')).toBe(true);
    expect(kiemTraChecksum('9900302.00AY1AZFCA6')).toBe(false);
  });

  it('đọc bản tin trả lời mượn (12), tách trường và hạn trả', () => {
    const raw = dongGoi('121NNY20270105    101500AOUTH|AA22510423|AB0100500000|AJHọc máy cơ bản|AH20270204    235900|AFMượn thành công|', 3);
    const b = docBanTin(raw);
    expect(b.code).toBe('12');
    expect(b.fixed[0]).toBe('1');
    expect(b.fields.AB[0]).toBe('0100500000');
    expect(docHanTra(b.fields.AH[0])).toBe('2027-02-04');
    expect(b.fields.AY[0]).toBe('3');
  });

  it('bản tin yêu cầu đúng phần cố định', () => {
    const c = { institution: 'UTH', location: 'CS1', user: 'u', password: 'p' };
    const d = new Date(2027, 0, 5, 10, 15, 0);
    expect(banTin.muon(c, '22510423', '0100500000', d)).toBe('11NN20270105    10150020270105    101500AOUTH|AA22510423|AB0100500000|AC|BON|BIN|');
    expect(banTin.banDoc(c, '22510423', d).slice(0, 2 + 3 + 18 + 10)).toBe('6300120270105    101500   Y      ');
  });
});

/** Máy chủ SIP2 giả: đủ để kiểm tra adapter TCP, đăng nhập, mượn, trả, phí */
function mayChuGia(): Promise<{ server: Server; port: number; nhan: string[] }> {
  const nhan: string[] = [];
  const server = createServer((s) => {
    let buf = '';
    s.on('data', (d) => {
      buf += d.toString('utf8');
      let k: number;
      while ((k = buf.indexOf('\r')) >= 0) {
        const msg = buf.slice(0, k);
        buf = buf.slice(k + 1);
        nhan.push(msg);
        const code = msg.slice(0, 2);
        const date = '20270105    101500';
        const reply =
          code === '93' ? (msg.includes('COsai|') ? '940' : '941')
          : code === '11' ? (msg.includes('AB999|') ? `120NNN${date}AOUTH|AA1|AB999|AFSách đang có người đặt|` : `121NNY${date}AOUTH|AA1|AB1|AJSách A|AH20270204    235900|`)
          : code === '09' ? `101YNN${date}AOUTH|AB1|AJSách A|`
          : code === '29' ? `301NNN${date}AOUTH|AH2027-03-01|`
          : code === '63' ? `64              001${date}000000000000000000000000AOUTH|AA1|AENguyễn|BLY|BV12000|`
          : code === '37' ? `38Y${date}AOUTH|AA1|`
          : '96';
        s.write(dongGoi(reply, 0) + '\r', 'utf8');
      }
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, port: (server.address() as any).port, nhan })));
}

describe('SIP2 – adapter qua TCP', () => {
  let srv: Awaited<ReturnType<typeof mayChuGia>>;
  let a: Sip2Adapter;
  beforeAll(async () => {
    srv = await mayChuGia();
    a = new Sip2Adapter({ host: '127.0.0.1', port: srv.port, timeoutMs: 2000, institution: 'UTH', location: 'CS1', user: 'sc', password: 'pw' });
  });
  afterAll(() => srv.server.close());

  it('đăng nhập rồi mượn, lấy hạn trả', async () => {
    const r = await a.muon('22510423', '0100500000');
    expect(r).toEqual(expect.objectContaining({ ok: true, dueDate: '2027-02-04', titleName: 'Sách A' }));
    expect(srv.nhan.some((m) => m.startsWith('9300CNsc|COpw|'))).toBe(true);
  });

  it('bị từ chối thì trả câu thông báo của phần mềm thư viện', async () => {
    const r = await a.muon('22510423', '999');
    expect(r.ok).toBe(false);
    expect(r.message).toBe('Sách đang có người đặt');
  });

  it('trả, gia hạn, phí, ghi nhận đã thu', async () => {
    expect((await a.tra('1')).ok).toBe(true);
    expect((await a.giaHan('1', '1')).dueDate).toBe('2027-03-01');
    expect(await a.banDoc('1')).toEqual(expect.objectContaining({ valid: true, blocked: false, feeAmount: 12000 }));
    expect((await a.ghiNhanTraPhi('1', 12000, 'pay_1')).ok).toBe(true);
  });

  it('sai mật khẩu đăng nhập → lỗi', async () => {
    const b = new Sip2Adapter({ host: '127.0.0.1', port: srv.port, timeoutMs: 2000, institution: 'UTH', location: 'CS1', user: 'sc', password: 'sai' });
    await expect(b.tra('1')).rejects.toThrow('đăng nhập');
  });

  it('máy chủ không phản hồi → lỗi kết nối', async () => {
    const b = new Sip2Adapter({ host: '127.0.0.1', port: 1, timeoutMs: 500, institution: 'UTH', location: 'CS1', user: '', password: '' });
    await expect(b.tra('1')).rejects.toThrow('SIP2');
  });
});

describe('Khung tích hợp phần mềm thư viện riêng (ILS_MODE=CUSTOM)', () => {
  const { PhanMemRiengAdapter } = require('../data/tich-hop/phan-mem-rieng.adapter');
  const { ThuVienNgoaiLoi } = require('../data/tich-hop/thu-vien-ngoai');
  it('chưa viết thì báo lỗi kỹ thuật rõ ràng (BE 1 trả 503 ILS_UNAVAILABLE), không âm thầm cho mượn', async () => {
    const a = new PhanMemRiengAdapter('', '');
    expect(a.mode).toBe('CUSTOM');
    await expect(a.muon('22510423', '0100500000')).rejects.toBeInstanceOf(ThuVienNgoaiLoi);
    await expect(a.ghiNhanTraPhi('22510423', 5000, 'x')).rejects.toThrow(/phan-mem-rieng.adapter.ts/);
  });
});
