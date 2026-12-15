import { INestApplication } from '@nestjs/common';
import { Db } from '../src/chung/db';
import { APP_CONFIG, AppConfig } from '../src/chung/config';
import { KetQuaLuuThong, THU_VIEN_NGOAI, ThuVienNgoai, ThuVienNgoaiLoi } from '../02-thu-vien/data/tich-hop/thu-vien-ngoai';
import { api, dangNhap, dangNhapNhanSu, dungApp, noiBo } from './helpers';

jest.setTimeout(60_000);

/** Phần mềm thư viện giả (thay cho máy chủ SIP2 thật) */
class PhanMemThuVienGia implements ThuVienNgoai {
  readonly mode = 'SIP2' as const;
  dangMuon = new Map<string, string>(); // barcode → patron
  phi = new Map<string, number>();
  daThu: { patron: string; amount: number; txnId: string }[] = [];
  sap = false;
  private kt() {
    if (this.sap) throw new ThuVienNgoaiLoi('mất kết nối');
  }
  async muon(patron: string, barcode: string): Promise<KetQuaLuuThong> {
    this.kt();
    if (barcode === 'ILS-CHAN') return { ok: false, message: 'Bạn đọc đang bị khóa trên phần mềm thư viện' };
    if (this.dangMuon.has(barcode)) return { ok: false, message: 'Sách đang được mượn' };
    this.dangMuon.set(barcode, patron);
    return { ok: true, dueDate: '2027-02-20', titleName: 'Sách từ ILS' };
  }
  async tra(barcode: string) {
    this.kt();
    return { ok: this.dangMuon.delete(barcode) };
  }
  async giaHan() {
    this.kt();
    return { ok: true, dueDate: '2027-03-20' };
  }
  async banSach(barcode: string) {
    this.kt();
    return barcode.startsWith('ILS-') ? { found: true, titleName: `Sách ${barcode}` } : { found: false };
  }
  async banDoc(patron: string) {
    this.kt();
    return { valid: true, blocked: false, feeAmount: this.phi.get(patron) ?? 0 };
  }
  async ghiNhanTraPhi(patron: string, amount: number, txnId: string) {
    this.kt();
    this.daThu.push({ patron, amount, txnId });
    this.phi.set(patron, Math.max(0, (this.phi.get(patron) ?? 0) - amount));
    return { ok: true };
  }
}

let app: INestApplication;
let db: Db;
let ils: PhanMemThuVienGia;
let sv: string, thuThu: string;
let cs1: string;

beforeAll(async () => {
  ils = new PhanMemThuVienGia();
  ({ app } = await dungApp((b) => b.overrideProvider(THU_VIEN_NGOAI).useValue(ils)));
  (app.get(APP_CONFIG) as AppConfig).ils.mode = 'SIP2';
  db = app.get(Db);
  cs1 = (await db.one(`SELECT id FROM campus WHERE code = 'CS1'`)).id;
  sv = await dangNhap(app, 'anh.nm22@truong.edu.vn');
  await api(app, sv).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
  thuThu = await dangNhapNhanSu(app, 'thuthu.cs1@truong.edu.vn');
});

afterAll(async () => {
  await app.close();
});

describe('Tích hợp phần mềm thư viện (ILS_MODE=SIP2)', () => {
  let loanId: string;

  it('tự mượn: phần mềm thư viện quyết định hạn trả; sách chưa có bản sao thì tự tạo', async () => {
    const r = await api(app, sv).post('/loans', 'ils-1').send({ barcode: 'ILS-0001', campus_id: cs1 }).expect(201);
    expect(r.body.loan.due_date).toBe('2027-02-20');
    expect(r.body.title_name).toBe('Sách ILS-0001');
    expect(ils.dangMuon.get('ILS-0001')).toBe('22510423');
    loanId = r.body.loan.id;
  });

  it('phần mềm thư viện từ chối → 422 kèm câu thông báo của nó; mất kết nối → 503', async () => {
    await db.exec(`INSERT INTO title (name) VALUES ('Sách chặn') `);
    await db.exec(`INSERT INTO copy (title_id, barcode, campus_id) SELECT id, 'ILS-CHAN', $1 FROM title WHERE name = 'Sách chặn'`, [cs1]);
    const r = await api(app, sv).post('/loans', 'ils-2').send({ barcode: 'ILS-CHAN', campus_id: cs1 }).expect(422);
    expect(r.body.code).toBe('ILS_REJECTED');
    expect(r.body.message).toContain('bị khóa');
    ils.sap = true;
    expect((await api(app, sv).post('/loans', 'ils-3').send({ barcode: 'ILS-0002', campus_id: cs1 }).expect(503)).body.code).toBe('ILS_UNAVAILABLE');
    ils.sap = false;
  });

  it('gia hạn theo hạn của phần mềm thư viện; trả sách không tự tính phạt', async () => {
    const g = await api(app, sv).post(`/loans/${loanId}/renew`).expect(201);
    expect(g.body.due_date).toBe('2027-03-20');
    const t = await api(app, sv).post('/returns', 'ils-4').send({ barcode: 'ILS-0001', campus_id: cs1 }).expect(201);
    expect(t.body.fine_amount).toBe(0);
    expect(ils.dangMuon.has('ILS-0001')).toBe(false);
  });

  it('quầy, biên mục, đặt trước làm trên phần mềm thư viện → 409 MANAGED_BY_ILS', async () => {
    expect((await api(app, thuThu).post('/counter/loans').send({ reader: '22510423', barcode: 'ILS-0001', campus_id: cs1 }).expect(409)).body.code).toBe('MANAGED_BY_ILS');
    await api(app, thuThu).post('/admin/titles').send({ name: 'X' }).expect(409);
    const title = await db.one(`SELECT id FROM title LIMIT 1`);
    await api(app, sv).post('/reservations').send({ title_id: title.id, pickup_campus_id: cs1 }).expect(409);
  });

  it('phí phạt lấy từ phần mềm thư viện; trả qua app xong thì báo lại (Fee Paid)', async () => {
    ils.phi.set('22510423', 12_000);
    const f = await api(app, sv).get('/me/fines?status=UNPAID').expect(200);
    expect(f.body).toHaveLength(1);
    expect(f.body[0]).toEqual(expect.objectContaining({ fine_type: 'ILS_BALANCE', amount: 12_000 }));
    const p = await api(app, sv).post(`/fines/${f.body[0].id}/pay`, 'ils-phat').expect(201);
    await noiBo(app).post(`/internal/payments/fines/${f.body[0].id}/succeeded`).send({ payment_ref: p.body.payment.payment_ref, amount: 12_000 }).expect(200);
    expect(ils.daThu).toEqual([{ patron: '22510423', amount: 12_000, txnId: p.body.payment.payment_ref }]);
    expect((await db.one('SELECT ils_sync FROM fine WHERE id = $1', [f.body[0].id])).ils_sync).toBe('DONE');
    expect((await api(app, sv).get('/me/fines?status=UNPAID')).body).toHaveLength(0);
  });
});
