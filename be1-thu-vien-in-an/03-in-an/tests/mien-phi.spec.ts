import { loadConfig } from '../../src/chung/config';
import { MienPhiService } from '../domain/mien-phi.service';

describe('Tờ miễn phí theo quy tắc đã chốt 16/12/2026', () => {
  const cu = { ...process.env };
  afterEach(() => { process.env = { ...cu }; });

  it('mặc định 3 tờ/tháng cho mọi bạn đọc (sinh viên, giảng viên, cán bộ), cả in màu và A3', () => {
    delete process.env.FREE_SHEETS_GROUPS;
    delete process.env.FREE_SHEETS_ONLY_A4_BW;
    delete process.env.FREE_SHEETS_PER_MONTH;
    const cfg = loadConfig();
    const s = new MienPhiService({} as any, cfg);
    expect(cfg.rules.freeSheetsPerMonth).toBe(3);
    for (const g of ['STUDENT', 'LECTURER', 'STAFF']) expect(s.duocHuong(g)).toBe(true);
    expect(s.tuyChonHopLe('A3', 'COLOR')).toBe(true);
    expect(s.tuyChonHopLe('A4', 'BW')).toBe(true);
  });

  it('hạn mức hoàn tiền theo bạn đọc mặc định 100.000đ trong 30 ngày', () => {
    delete process.env.REFUND_MAX_AMOUNT_PER_READER_30D;
    expect(loadConfig().rules.refundMaxAmountPerReader30d).toBe(100_000);
  });
});
