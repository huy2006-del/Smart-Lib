import { INestApplication } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { Db } from '../src/chung/db';
import { Be2FakeClient } from '../src/chung/be2/be2.fake';
import { NhacHanJob } from '../02-thu-vien/domain/nhac-han.job';
import { LenhInService } from '../03-in-an/domain/lenh-in.service';
import { APP_CONFIG, AppConfig } from '../src/chung/config';
import { DuLieuCaNhanService } from '../01-dinh-danh-phan-quyen/domain/du-lieu-ca-nhan.service';
import { api, dangNhap, dangNhapNhanSu, dungApp, noiBo, quenTotp } from './helpers';

jest.setTimeout(60_000);

let app: INestApplication;
let be2: Be2FakeClient;
let db: Db;
let sv: string, sv2: string, thuThu: string, quanTri: string, keToan: string;
let cfg: AppConfig;
let cs1: string, cs2: string;

async function pdf(pages: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  return Buffer.from(await d.save());
}

beforeAll(async () => {
  ({ app, be2 } = await dungApp());
  db = app.get(Db);
  cfg = app.get(APP_CONFIG);
  sv = await dangNhap(app, 'anh.nm22@truong.edu.vn');
  sv2 = await dangNhap(app, 'binh.tv23@truong.edu.vn');
  await api(app, sv2).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
  thuThu = await dangNhapNhanSu(app, 'thuthu.cs1@truong.edu.vn');
  quanTri = await dangNhapNhanSu(app, 'quantri@truong.edu.vn');
  keToan = await dangNhapNhanSu(app, 'ketoan@truong.edu.vn');
  cs1 = (await db.one(`SELECT id FROM campus WHERE code = 'CS1'`)).id;
  cs2 = (await db.one(`SELECT id FROM campus WHERE code = 'CS2'`)).id;
});

afterAll(async () => {
  await app.close();
});

describe('01 Định danh và phân quyền', () => {
  it('chưa đồng ý dữ liệu thì không mượn, không in; đồng ý xong thì được', async () => {
    const r = await api(app, sv).get('/me').expect(200);
    expect(r.body.can_borrow).toBe(false);
    expect(r.body.borrow_block_reasons).toContain('CONSENT_REQUIRED');
    expect(r.body.consent_required).toBe(true);
    const m = await api(app, sv).post('/loans', 'k-chua-dong-y').send({ barcode: '0100500000', campus_id: cs1 }).expect(403);
    expect(m.body.code).toBe('CONSENT_REQUIRED');
    await api(app, sv).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
    const r2 = await api(app, sv).get('/me');
    expect(r2.body.consent_required).toBe(false);
    expect(r2.body.can_borrow).toBe(true);
  });

  it('nhân sự chưa qua 2FA: không dùng được quyền nhân sự', async () => {
    const r = await request(app.getHttpServer()).post('/auth/dev-login').send({ email: 'thuthu.cs1@truong.edu.vn' }).expect(200);
    expect(r.body.mfa_required).toBe(true);
    expect(r.body.mfa_enrolled).toBe(true);
    const x = await api(app, r.body.access_token).get('/admin/readers?q=anh').expect(401);
    expect(x.body.code).toBe('MFA_REQUIRED');
    // nhập sai mã
    const v = await api(app, r.body.access_token).post('/auth/mfa/verify').send({ code: '000000' });
    expect([200, 401]).toContain(v.status);
    if (v.status === 401) expect(v.body.code).toBe('MFA_INVALID');
    // đã kích hoạt thì không tạo lại bí mật được
    await api(app, r.body.access_token).post('/auth/mfa/setup').expect(409);
    // refresh giữ trạng thái chưa 2FA
    const rf = await request(app.getHttpServer()).post('/auth/refresh').send({ refresh_token: r.body.refresh_token }).expect(200);
    await api(app, rf.body.access_token).get('/admin/readers?q=anh').expect(401);
    // sinh viên không cần 2FA và không tạo được
    await api(app, sv).post('/auth/mfa/setup').expect(403);
  });

  it('quản trị đặt lại 2FA cho nhân sự (ghi audit)', async () => {
    const id = (await db.one(`SELECT id FROM app_user WHERE email = 'ketoan@truong.edu.vn'`)).id;
    await api(app, thuThu).delete(`/admin/staff/${id}/mfa`).expect(403);
    await api(app, quanTri).delete(`/admin/staff/${id}/mfa`).expect(200);
    expect(be2.audits.some((a) => a.action === 'MFA_RESET' && a.targetId === id)).toBe(true);
  });

  it('chưa đăng nhập → 401; sinh viên gọi API quản trị → 403', async () => {
    await request(app.getHttpServer()).get('/me').expect(401);
    await api(app, sv).get('/admin/readers?q=anh').expect(403);
    await api(app, thuThu).get('/admin/readers?q=anh').expect(200);
  });

  it('kế toán xem được lệnh in mọi cơ sở nhưng không thao tác quầy', async () => {
    quenTotp('ketoan@truong.edu.vn'); // 2FA vừa bị đặt lại: thiết lập lại từ đầu
    keToan = await dangNhapNhanSu(app, 'ketoan@truong.edu.vn');
    await api(app, keToan).get(`/admin/print-jobs?campus_id=${cs2}`).expect(200);
    await api(app, keToan).post('/counter/returns').send({ barcode: '0100500000', campus_id: cs1 }).expect(403);
  });

  it('thủ thư không thao tác được cơ sở khác', async () => {
    await api(app, thuThu).post('/counter/loans').send({ reader: '23510001', barcode: '0100500200', campus_id: cs2 }).expect(403);
  });

  it('refresh token cấp phiên mới', async () => {
    const r = await request(app.getHttpServer()).post('/auth/dev-login').send({ email: 'anh.nm22@truong.edu.vn' });
    const r2 = await request(app.getHttpServer()).post('/auth/refresh').send({ refresh_token: r.body.refresh_token }).expect(200);
    expect(r2.body.access_token).toBeTruthy();
    // access token không dùng làm refresh được
    await request(app.getHttpServer()).post('/auth/refresh').send({ refresh_token: r.body.access_token }).expect(401);
  });
});

describe('02 Thư viện', () => {
  let loanId: string;

  it('tra cứu sách và tồn kho', async () => {
    const r = await api(app, sv).get(`/titles?q=học máy&campus_id=${cs1}`).expect(200);
    expect(r.body.items[0].name).toBe('Học máy cơ bản');
    expect(r.body.items[0].available_copies).toBe(2);
  });

  it('tự mượn ngoài mạng thư viện bị chặn (chống quét mã vạch trên ảnh)', async () => {
    await db.exec(`UPDATE campus SET self_service_networks = '["10.20.0.0/16"]' WHERE id = $1`, [cs1]);
    const r = await api(app, sv).post('/loans', 'k-ngoai-mang').send({ barcode: '0100500000', campus_id: cs1 }).set('X-Forwarded-For', '113.161.1.1').expect(403);
    expect(r.body.code).toBe('OUTSIDE_LIBRARY_NETWORK');
    await db.exec(`UPDATE campus SET self_service_networks = '[]' WHERE id = $1`, [cs1]);
  });

  it('mỗi cơ sở một dải Wi-Fi riêng: quản trị đặt dải, không cho trùng cơ sở khác, app tự nhận cơ sở', async () => {
    await api(app, thuThu).put(`/admin/campuses/${cs1}/networks`).send({ cidrs: ['10.20.0.0/16'] }).expect(403);
    await api(app, quanTri).put(`/admin/campuses/${cs1}/networks`).send({ cidrs: ['10.20.0.300/16'] }).expect(400);
    const r = await api(app, quanTri).put(`/admin/campuses/${cs1}/networks`).send({ cidrs: ['10.20.0.0/16'] }).expect(200);
    expect(r.body.self_service_networks).toEqual(['10.20.0.0/16']);
    const trung = await api(app, quanTri).put(`/admin/campuses/${cs2}/networks`).send({ cidrs: ['10.20.5.0/24'] }).expect(409);
    expect(trung.body.code).toBe('NETWORK_OVERLAP');
    await api(app, quanTri).put(`/admin/campuses/${cs2}/networks`).send({ cidrs: ['10.30.0.0/16'] }).expect(200);

    const tai1 = await api(app, sv).get('/campuses/current').set('X-Forwarded-For', '10.20.7.8').expect(200);
    expect(tai1.body).toMatchObject({ in_library_network: true, campus: { id: cs1, code: 'CS1' } });
    const tai2 = await api(app, sv).get('/campuses/current').set('X-Forwarded-For', '10.30.1.1').expect(200);
    expect(tai2.body.campus.id).toBe(cs2);
    const ngoai = await api(app, sv).get('/campuses/current').set('X-Forwarded-For', '113.161.1.1').expect(200);
    expect(ngoai.body).toEqual({ in_library_network: false, campus: null });
    const r403 = await api(app, sv).post('/loans', 'k-ngoai-mang-2').send({ barcode: '0100500000' }).set('X-Forwarded-For', '113.161.1.1').expect(403);
    expect(r403.body.code).toBe('OUTSIDE_LIBRARY_NETWORK');
  });

  it('tự mượn bằng mã vạch không cần gửi cơ sở (tự điền theo Wi-Fi), gửi lại cùng Idempotency-Key không tạo loan thứ hai', async () => {
    const r1 = await api(app, sv).post('/loans', 'k-muon-1').send({ barcode: '0100500000' }).set('X-Forwarded-For', '10.20.7.8').expect(201);
    const r2 = await api(app, sv).post('/loans', 'k-muon-1').send({ barcode: '0100500000' }).set('X-Forwarded-For', '10.20.7.8').expect(201);
    expect(r1.body.loan.borrow_campus_id).toBe(cs1);
    await api(app, quanTri).put(`/admin/campuses/${cs1}/networks`).send({ cidrs: [] }).expect(200);
    await api(app, quanTri).put(`/admin/campuses/${cs2}/networks`).send({ cidrs: [] }).expect(200);
    const thieu = await api(app, sv2).post('/loans', 'k-thieu-coso').send({ barcode: '0100500001' }).expect(400);
    expect(thieu.body.code).toBe('CAMPUS_REQUIRED');
    expect(r2.headers['idempotent-replayed']).toBe('true');
    expect(r2.body.loan.id).toBe(r1.body.loan.id);
    loanId = r1.body.loan.id;
    expect((await db.one('SELECT count(*) AS n FROM loan WHERE copy_id = $1', [r1.body.loan.copy_id])).n).toBe(1);
  });

  it('thiếu Idempotency-Key → 400', async () => {
    await api(app, sv).post('/loans').send({ barcode: '0100500001', campus_id: cs1 }).expect(400);
  });

  it('người khác mượn cuốn đang mượn → 409; luận văn → 422', async () => {
    const r = await api(app, sv2).post('/loans', 'k-muon-2').send({ barcode: '0100500000', campus_id: cs1 }).expect(409);
    expect(r.body.code).toBe('COPY_NOT_AVAILABLE');
    const r2 = await api(app, sv2).post('/loans', 'k-muon-3').send({ barcode: '0100500300', campus_id: cs1 }).expect(422);
    expect(r2.body.code).toBe('IN_LIBRARY_USE_ONLY');
  });

  it('đặt trước sách đang mượn → khi trả thì giữ cho người đặt', async () => {
    // cuốn còn lại của đầu sách cũng mượn để hết sách sẵn
    await api(app, sv).post('/loans', 'k-muon-4').send({ barcode: '0100500001', campus_id: cs1 }).expect(201);
    const title = await db.one(`SELECT id FROM title WHERE name = 'Học máy cơ bản'`);
    const res = await api(app, sv2).post('/reservations').send({ title_id: title.id, pickup_campus_id: cs1 }).expect(201);
    expect(res.body.queue_position).toBe(1);
    // có người đặt trước → không gia hạn được
    const g = await api(app, sv).post(`/loans/${loanId}/renew`).expect(422);
    expect(g.body.code).toBe('RENEW_HAS_RESERVATION');
    await api(app, sv).post('/returns', 'k-tra-1').send({ barcode: '0100500000', campus_id: cs1 }).expect(201);
    const r = await db.one('SELECT status FROM reservation WHERE id = $1', [res.body.id]);
    expect(r.status).toBe('READY');
    // người khác không mượn được cuốn đang giữ
    await api(app, sv).post('/loans', 'k-muon-5').send({ barcode: '0100500000', campus_id: cs1 }).expect(409);
    await api(app, sv2).post('/loans', 'k-muon-6').send({ barcode: '0100500000', campus_id: cs1 }).expect(201);
    expect((await db.one('SELECT status FROM reservation WHERE id = $1', [res.body.id])).status).toBe('FULFILLED');
  });

  it('gia hạn khi đủ điều kiện, lần 2 bị chặn', async () => {
    const l = await api(app, sv).post('/loans', 'k-muon-7').send({ barcode: '0100500100', campus_id: cs1 }).expect(201);
    const due0 = l.body.loan.due_date;
    const r = await api(app, sv).post(`/loans/${l.body.loan.id}/renew`).expect(201);
    expect(r.body.renew_count).toBe(1);
    expect(r.body.due_date > due0).toBe(true);
    const r2 = await api(app, sv).post(`/loans/${l.body.loan.id}/renew`).expect(422);
    expect(r2.body.code).toBe('RENEW_MAX_RENEWALS');
  });

  it('quá hạn: nhắc hạn, phạt theo ngày, khóa mượn mới, trả sách rồi trả phạt', async () => {
    await db.exec(`UPDATE loan SET due_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 3 WHERE copy_id = (SELECT id FROM copy WHERE barcode = '0100500001')`);
    const job = app.get(NhacHanJob);
    const r1 = await job.chay();
    expect(r1.sent).toBeGreaterThan(0);
    const r2 = await job.chay();
    expect(r2.sent).toBe(0); // không gửi trùng
    const me = await api(app, sv).get('/me').expect(200);
    expect(me.body.can_borrow).toBe(false);
    const fines = await api(app, sv).get('/me/fines?status=UNPAID').expect(200);
    expect(fines.body[0].amount).toBe(3000);
    // chưa trả sách thì chưa trả phạt được
    await api(app, sv).post(`/fines/${fines.body[0].id}/pay`, 'k-phat-0').expect(409);
    // thủ thư nhận trả tại quầy
    const tra = await api(app, thuThu).post('/counter/returns').send({ barcode: '0100500001', campus_id: cs1 }).expect(201);
    expect(tra.body.fine_amount).toBe(3000);
    // Trả theo từng khoản qua MoMo/VietQR: bấm hai lần ra cùng một giao dịch
    const mienTT = await api(app, thuThu).post(`/admin/fines/${fines.body[0].id}/waive`).send({ reason: 'xin miễn' }).expect(403);
    expect(mienTT.body.message).toContain('Chỉ quản trị');
    const p1 = await api(app, sv).post(`/fines/${fines.body[0].id}/pay`, 'k-phat-1').expect(201);
    const p2 = await api(app, sv).post(`/fines/${fines.body[0].id}/pay`, 'k-phat-2').expect(201);
    expect(p1.body.payment.pay_url).toContain('momo');
    expect(p2.body.payment.payment_ref).toBe(p1.body.payment.payment_ref);
    await noiBo(app).post(`/internal/payments/fines/${fines.body[0].id}/succeeded`).send({ payment_ref: 'sai', amount: 3000 }).expect(409);
    await noiBo(app).post(`/internal/payments/fines/${fines.body[0].id}/succeeded`).send({ payment_ref: p1.body.payment.payment_ref, amount: 3000 }).expect(200);
    await noiBo(app).post(`/internal/payments/fines/${fines.body[0].id}/succeeded`).send({ payment_ref: p1.body.payment.payment_ref, amount: 3000 }).expect(200);
    expect((await db.one('SELECT status FROM fine WHERE id = $1', [fines.body[0].id])).status).toBe('PAID');
    expect((await api(app, sv).get('/me')).body.can_borrow).toBe(true);
  });

  it('đồng bộ offline: áp dụng, chống trùng, báo xung đột', async () => {
    const tx = [
      { client_txn_id: 'off-00000001', type: 'BORROW', reader: '23510001', barcode: '0100500200', occurred_at: new Date(Date.now() - 3600_000).toISOString() },
      { client_txn_id: 'off-00000002', type: 'BORROW', reader: 'MG-0093381', barcode: '0100500200', occurred_at: new Date(Date.now() - 1800_000).toISOString() },
    ];
    const r = await api(app, thuThu).post('/counter/sync').send({ campus_id: cs1, transactions: tx }).expect(201);
    expect(r.body.map((x: any) => x.result)).toEqual(['APPLIED', 'CONFLICT']);
    const r2 = await api(app, thuThu).post('/counter/sync').send({ campus_id: cs1, transactions: tx }).expect(201);
    expect(r2.body.map((x: any) => x.result)).toEqual(['DUPLICATE', 'DUPLICATE']);
    const c = await api(app, thuThu).get(`/counter/conflicts?campus_id=${cs1}`).expect(200);
    expect(c.body).toHaveLength(1);
  });

  it('chính sách chồng ngày hiệu lực → 409; thủ thư không tạo được chính sách', async () => {
    const p = { user_group: 'STUDENT', material_type: 'BOOK', max_items: 5, loan_days: 30, max_renewals: 1, renew_days: 15, fine_per_day: 1000, effective_from: '2026-06-01' };
    await api(app, thuThu).post('/admin/loan-policies').send(p).expect(403);
    const r = await api(app, quanTri).post('/admin/loan-policies').send(p).expect(409);
    expect(r.body.code).toBe('POLICY_OVERLAP');
  });

  it('nhập danh mục: dry run báo mã vạch trùng', async () => {
    const r = await api(app, quanTri)
      .post('/admin/catalog/import')
      .send({ dry_run: true, items: [{ name: 'Sách mới', copies: [{ barcode: '0100500000', campus_code: 'CS1' }, { barcode: 'X1', campus_code: 'CS9' }] }] })
      .expect(201);
    expect(r.body.errors.map((e: any) => e.error).sort()).toEqual(['BARCODE_EXISTS', 'UNKNOWN_CAMPUS']);
  });
});


describe('03 + 04 In ấn: trả tiền theo lệnh, nhả bằng QR trên máy', () => {
  let fileId: string;
  let jobId: string;
  let userId: string;
  const QR_MAY = 'SLP1.CS1-T1-01';
  const QR_MAY_DEN_TRANG = 'SLP1.CS1-T2-02';

  async function taiFile(token: string, pages: number) {
    const buf = await pdf(pages);
    const init = await api(app, token).post('/print-files').send({ original_name: 'BaoCao.pdf', content_type: 'application/pdf', size_bytes: buf.length }).expect(201);
    const key = decodeURIComponent(init.body.upload_url.split('/dev-storage/')[1]);
    await request(app.getHttpServer()).put(`/dev-storage/${encodeURIComponent(key)}`).set('content-type', 'application/pdf').send(buf).expect(200);
    await api(app, token).post(`/print-files/${init.body.file_id}/complete`).expect(200);
    for (let i = 0; i < 50; i++) {
      const f = await api(app, token).get(`/print-files/${init.body.file_id}`);
      if (f.body.status !== 'PROCESSING') return f.body;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('Xử lý file quá lâu');
  }

  /** Gửi lệnh và giả lập BE 2 báo đã nhận tiền */
  async function guiVaTra(token: string, body: any, key: string) {
    const q = await api(app, token).post('/print-jobs/quote').send(body).expect(200);
    const j = await api(app, token).post('/print-jobs', key).send({ quote_id: q.body.quote_id }).expect(201);
    if (j.body.status === 'AWAITING_PAYMENT') {
      await noiBo(app).post(`/internal/payments/print-jobs/${j.body.id}/succeeded`).send({ payment_ref: j.body.payment.payment_ref, amount: j.body.amount_held }).expect(200);
    }
    return j.body;
  }

  beforeAll(async () => {
    userId = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
  });

  it('tải file, BE chuyển và đếm trang', async () => {
    const f = await taiFile(sv, 12);
    expect(f.status).toBe('READY');
    expect(f.page_count).toBe(12);
    fileId = f.id;
    // người khác sửa đường dẫn để xem file → 404
    await api(app, sv2).get(`/print-files/${fileId}`).expect(404);
  });

  it('xem giá tách phần miễn phí; gửi lệnh nhận link MoMo/VietQR, chưa trả thì chưa in được', async () => {
    const q = await api(app, sv).post('/print-jobs/quote').send({ file_id: fileId, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'BW', duplex: true }).expect(200);
    expect(q.body.sheets).toBe(6);
    expect(q.body.free_sheets).toBe(3);
    expect(q.body.paid_sheets).toBe(3);
    expect(q.body.total).toBe(3 * 750);
    const j = await api(app, sv).post('/print-jobs', 'k-in-1').send({ quote_id: q.body.quote_id }).expect(201);
    expect(j.body.status).toBe('AWAITING_PAYMENT');
    expect(j.body.payment_mode).toBe('PER_JOB');
    expect(j.body.payment.qr_content).toBeTruthy();
    jobId = j.body.id;
    const quota = await api(app, sv).get('/me/free-quota').expect(200);
    expect(quota.body.held).toBe(3);
    // dùng lại báo giá → 409
    await api(app, sv).post('/print-jobs', 'k-in-2').send({ quote_id: q.body.quote_id }).expect(409);
    // chưa trả tiền thì quét máy không có lệnh để nhả
    const r = await api(app, sv).post('/print-jobs/release', 'k-nha-0').send({ printer_qr: QR_MAY }).expect(404);
    expect(r.body.code).toBe('NO_JOB_TO_RELEASE');
  });

  it('BE 2 báo nhận tiền: sai số tiền bị từ chối, đúng thì HELD; báo lặp không sao', async () => {
    const j = await db.one('SELECT payment_ref, amount_held FROM print_job WHERE id = $1', [jobId]);
    await noiBo(app).post(`/internal/payments/print-jobs/${jobId}/succeeded`).send({ payment_ref: j.payment_ref, amount: 1 }).expect(422);
    const r = await noiBo(app).post(`/internal/payments/print-jobs/${jobId}/succeeded`).send({ payment_ref: j.payment_ref, amount: j.amount_held }).expect(200);
    expect(r.body.status).toBe('HELD');
    expect(r.body.amount_paid).toBe(2250);
    await noiBo(app).post(`/internal/payments/print-jobs/${jobId}/succeeded`).send({ payment_ref: j.payment_ref, amount: j.amount_held }).expect(200);
    await request(app.getHttpServer()).post(`/internal/payments/print-jobs/${jobId}/succeeded`).send({ payment_ref: j.payment_ref, amount: j.amount_held }).expect(401);
  });

  it('thủ thư xem lệnh nhưng không thấy tên file', async () => {
    const r = await api(app, thuThu).get(`/print-jobs/${jobId}`).expect(200);
    expect(r.body.original_name).toBeUndefined();
    expect((await api(app, sv).get(`/print-jobs/${jobId}`)).body.original_name).toBe('BaoCao.pdf');
  });

  it('quét QR máy in: QR lạ bị từ chối, ngoài mạng thư viện bị chặn', async () => {
    expect((await api(app, sv).post('/print-jobs/release', 'k-nha-1').send({ printer_qr: 'https://la.vn/x' }).expect(422)).body.code).toBe('PRINTER_QR_INVALID');
    expect((await api(app, sv).post('/print-jobs/release', 'k-nha-2').send({ printer_qr: 'SLP1.KHONG-CO' }).expect(404)).body.code).toBe('PRINTER_NOT_FOUND');
    await db.exec(`UPDATE campus SET self_service_networks = '["10.20.0.0/16"]' WHERE id = $1`, [cs1]);
    const r = await api(app, sv).post('/print-jobs/release', 'k-nha-3').send({ printer_qr: QR_MAY }).set('X-Forwarded-For', '113.161.1.1').expect(403);
    expect(r.body.code).toBe('OUTSIDE_LIBRARY_NETWORK');
    await api(app, sv).post('/print-jobs/release', 'k-nha-4').send({ printer_qr: QR_MAY }).set('X-Forwarded-For', '10.20.3.4').expect(200);
    await db.exec(`UPDATE campus SET self_service_networks = '[]' WHERE id = $1`, [cs1]);
    expect(be2.dispatched.find((d) => d.jobId === jobId)!.printerId).toBe('prn-cs1-t1-01');
    // quét lại: lệnh đã nhả, không nhả hai lần
    await api(app, sv).post('/print-jobs/release', 'k-nha-5').send({ printer_qr: QR_MAY }).expect(404);
  });

  it('kẹt giấy sau 4 tờ: chỉ tính 1 tờ trả tiền, hoàn tự động phần chênh, file bị xóa', async () => {
    const now = Date.now();
    const ev = [
      { event_id: 'ev-1', job_id: jobId, printer_id: 'prn-cs1-t1-01', event_type: 'PROGRESS', sheets: 2, occurred_at: new Date(now).toISOString() },
      { event_id: 'ev-2', job_id: jobId, printer_id: 'prn-cs1-t1-01', event_type: 'JAM', sheets: 4, occurred_at: new Date(now + 1000).toISOString() },
    ];
    await noiBo(app).post('/internal/print-jobs/events').send({ events: ev }).expect(200);
    const dup = await noiBo(app).post('/internal/print-jobs/events').send({ events: ev }).expect(200);
    expect(dup.body.results.every((r: any) => r.reason === 'DUPLICATE')).toBe(true);
    // máy khác báo sự kiện cho lệnh này → bỏ qua
    const la = await noiBo(app).post('/internal/print-jobs/events').send({ events: [{ ...ev[1], event_id: 'ev-la', printer_id: 'prn-khac' }] }).expect(200);
    expect(la.body.results[0].reason).toBe('PRINTER_MISMATCH');
    const j = await db.one('SELECT * FROM print_job WHERE id = $1', [jobId]);
    expect(j.status).toBe('PARTIAL');
    expect(j.sheets_printed).toBe(4);
    expect(j.free_sheets_used).toBe(3);
    expect(j.amount_captured).toBe(750);
    expect(j.amount_refunded).toBe(1500);
    expect(j.settlement).toBe('DONE');
    expect(be2.refunds.find((r) => r.paymentRef === j.payment_ref)!.amount).toBe(1500);
    const q = await api(app, sv).get('/me/free-quota');
    expect(q.body.used).toBe(3);
    expect(q.body.held).toBe(0);
  });

  it('máy đen trắng bỏ qua lệnh màu; agent mất kết nối thì lệnh trở lại HELD', async () => {
    const f = await taiFile(sv2, 2);
    const j = await guiVaTra(sv2, { file_id: f.id, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'COLOR', duplex: false }, 'k-mau-1');
    const r = await api(app, sv2).post('/print-jobs/release', 'k-mau-2').send({ printer_qr: QR_MAY_DEN_TRANG }).expect(409);
    expect(r.body.details.skipped[0].reason).toBe('PRINTER_NO_COLOR');
    be2.dispatchFails = true;
    const r2 = await api(app, sv2).post('/print-jobs/release', 'k-mau-3').send({ printer_qr: QR_MAY }).expect(409);
    expect(r2.body.details.skipped[0].reason).toBe('AGENT_OFFLINE');
    be2.dispatchFails = false;
    expect((await db.one('SELECT status, printer_id FROM print_job WHERE id = $1', [j.id]))).toEqual({ status: 'HELD', printer_id: null });
  });

  it('hủy lệnh đã trả: hoàn toàn bộ; lệnh chưa trả quá hạn tự hủy; tiền về muộn thì hoàn', async () => {
    const held = (await api(app, sv2).get('/me/print-jobs?status=HELD').expect(200)).body[0];
    await api(app, sv).post(`/print-jobs/${held.id}/cancel`).expect(404);
    const c = await api(app, sv2).post(`/print-jobs/${held.id}/cancel`).expect(200);
    expect(c.body.status).toBe('CANCELLED');
    expect(c.body.amount_refunded).toBe(held.amount_paid);

    const f = await taiFile(sv2, 1);
    const q = await api(app, sv2).post('/print-jobs/quote').send({ file_id: f.id, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'COLOR', duplex: false }).expect(200);
    const j = await api(app, sv2).post('/print-jobs', 'k-tre-1').send({ quote_id: q.body.quote_id }).expect(201);
    await db.exec(`UPDATE print_job SET expires_at = now() - interval '1 minute' WHERE id = $1`, [j.body.id]);
    expect(await app.get(LenhInService).xuLyHetHan()).toBe(1);
    expect((await db.one('SELECT status, status_reason FROM print_job WHERE id = $1', [j.body.id]))).toEqual({ status: 'EXPIRED', status_reason: 'PAYMENT_TIMEOUT' });
    // MoMo báo tiền về sau khi lệnh đã hết hạn → ghi nhận và hoàn toàn bộ
    await noiBo(app).post(`/internal/payments/print-jobs/${j.body.id}/succeeded`).send({ payment_ref: j.body.payment.payment_ref, amount: j.body.amount_held }).expect(200);
    expect(be2.refunds.find((r) => r.paymentRef === j.body.payment.payment_ref)!.amount).toBe(j.body.amount_held);
  });

  it('BE 2 sập lúc hoàn tiền: lệnh vẫn chốt, quyết toán chờ và gọi lại sau', async () => {
    const f = await taiFile(sv2, 2);
    const j = await guiVaTra(sv2, { file_id: f.id, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'COLOR', duplex: false }, 'k-in-5');
    await api(app, sv2).post('/print-jobs/release', 'k-in-5r').send({ printer_qr: QR_MAY }).expect(200);
    be2.down = true;
    await noiBo(app).post('/internal/print-jobs/events').send({ events: [{ event_id: 'ev-x', job_id: j.id, event_type: 'ERROR', sheets: 1, occurred_at: new Date().toISOString() }] }).expect(200);
    expect((await db.one('SELECT status, settlement FROM print_job WHERE id = $1', [j.id]))).toEqual({ status: 'PARTIAL', settlement: 'PENDING' });
    be2.down = false;
    await app.get(LenhInService).quyetToanTon();
    expect((await db.one('SELECT settlement, amount_refunded FROM print_job WHERE id = $1', [j.id]))).toEqual({ settlement: 'DONE', amount_refunded: 2000 });
  });

  describe('chế độ ví (WALLET, khi có giấy phép)', () => {
    beforeAll(() => {
      cfg.payment.mode = 'WALLET';
    });
    afterAll(() => {
      cfg.payment.mode = 'PER_JOB';
    });

    it('giữ tiền ví khi gửi; thiếu tiền → 402; hai lệnh cùng lúc chỉ một lệnh giữ được', async () => {
      const f = await taiFile(sv, 20);
      const body = { file_id: f.id, campus_id: cs1, copies: 2, paper_size: 'A4', color: 'COLOR', duplex: false };
      be2.balances.set(userId, 100_000);
      const q1 = await api(app, sv).post('/print-jobs/quote').send(body).expect(200);
      const q2 = await api(app, sv).post('/print-jobs/quote').send(body).expect(200);
      expect(q1.body.total).toBe(80_000);
      const [a, b] = await Promise.all([
        api(app, sv).post('/print-jobs', 'k-dong-thoi-1').send({ quote_id: q1.body.quote_id }),
        api(app, sv).post('/print-jobs', 'k-dong-thoi-2').send({ quote_id: q2.body.quote_id }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 402]);
      const ok = a.status === 201 ? a.body : b.body;
      expect(ok.payment_mode).toBe('WALLET');
      await api(app, sv).post('/print-jobs/release', 'k-vi-nha').send({ printer_qr: QR_MAY }).expect(200);
      await noiBo(app).post('/internal/print-jobs/events').send({ events: [{ event_id: 'ev-vi', job_id: ok.id, event_type: 'DONE', sheets: 40, occurred_at: new Date().toISOString() }] }).expect(200);
      const j = await db.one('SELECT hold_ref, amount_captured FROM print_job WHERE id = $1', [ok.id]);
      expect(be2.holds.get(j.hold_ref)!.captured).toBe(80_000);
    });
  });
});

describe('Hoàn tiền in lỗi (SQ-07): mỗi lệnh một lần, có hạn mức theo bạn đọc', () => {
  let thuThuId: string, quanTriId: string, svId: string;
  beforeAll(async () => {
    thuThuId = (await db.one(`SELECT id FROM app_user WHERE email = 'thuthu.cs1@truong.edu.vn'`)).id;
    quanTriId = (await db.one(`SELECT id FROM app_user WHERE email = 'quantri@truong.edu.vn'`)).id;
    svId = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
  });

  it('lệnh có log kẹt giấy: thủ thư hoàn được, kèm tờ miễn phí; lần hai bị chặn; vượt số tiền bị chặn', async () => {
    const j = await db.one(`SELECT id, amount_captured FROM print_job WHERE user_id = $1 AND status = 'PARTIAL' LIMIT 1`, [svId]);
    const chk = await noiBo(app).get(`/internal/print-jobs/${j.id}/refund-check?requested_by=${thuThuId}`).expect(200);
    expect(chk.body.has_error_log).toBe(true);
    expect(chk.body.allowed_for_librarian).toBe(true);
    await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ amount: j.amount_captured + 1, reason: 'Kẹt giấy', requested_by: thuThuId }).expect(422);
    // không được tự hoàn cho mình
    const tu = await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Kẹt giấy', requested_by: svId }).expect(403);
    expect(tu.body.code).toBe('SELF_REFUND');
    const r = await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Kẹt giấy tờ thứ 5', requested_by: thuThuId }).expect(200);
    expect(r.body.amount).toBe(750);
    expect(r.body.free_sheets).toBe(3);
    expect(r.body.payment_ref).toBeTruthy();
    const lai = await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Gửi lại', requested_by: thuThuId }).expect(409);
    expect(lai.body.code).toBe('REFUND_ALREADY_DONE');
  });

  it('lệnh in đủ không có log lỗi: cần quản trị duyệt; vượt hạn mức 30 ngày cũng cần quản trị', async () => {
    const j = await db.one(`SELECT id FROM print_job WHERE status = 'COMPLETED' AND amount_captured > 0 LIMIT 1`);
    const r = await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Bản in mờ', requested_by: thuThuId }).expect(422);
    expect(r.body.code).toBe('NEEDS_ADMIN_NO_ERROR_LOG');
    await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Bản in mờ', requested_by: thuThuId, approved_by: thuThuId }).expect(422);
    await noiBo(app).post(`/internal/print-jobs/${j.id}/refunds`).send({ reason: 'Bản in mờ', requested_by: thuThuId, approved_by: quanTriId }).expect(200);

    cfg.rules.refundMaxCountPerReader30d = 1;
    const k = await db.one(`SELECT id, user_id FROM print_job WHERE status = 'PARTIAL' AND id NOT IN (SELECT job_id FROM print_refund) LIMIT 1`);
    await db.exec(`INSERT INTO print_refund (job_id, user_id, amount, reason, has_error_log, requested_by)
      SELECT id, user_id, 0, 'giả lập lần trước', true, $2 FROM print_job WHERE user_id = $1 AND status = 'CANCELLED' LIMIT 1`, [k.user_id, thuThuId]);
    const lim = await noiBo(app).post(`/internal/print-jobs/${k.id}/refunds`).send({ reason: 'Lỗi máy', requested_by: thuThuId }).expect(422);
    expect(lim.body.code).toBe('NEEDS_ADMIN_READER_LIMIT');
    cfg.rules.refundMaxCountPerReader30d = 3;
  });
});

describe('04 Chế độ sự cố rút gọn', () => {
  let incidentId: string;

  it('chỉ quản trị bật; khi bật, in miễn phí có hạn mức, không cần thanh toán', async () => {
    await api(app, thuThu).post('/admin/incidents').send({ scope: 'CAMPUS', campus_id: cs1, reason: 'Mất kết nối cổng thanh toán' }).expect(403);
    const r = await api(app, quanTri).post('/admin/incidents').send({ scope: 'CAMPUS', campus_id: cs1, reason: 'Mất kết nối cổng thanh toán', per_user_sheet_limit: 5 }).expect(201);
    incidentId = r.body.id;
    expect((await api(app, sv).get(`/incidents/active?campus_id=${cs1}`)).body.id).toBe(incidentId);
    const buf = await pdf(8);
    const init = await api(app, sv2).post('/print-files').send({ original_name: 'a.pdf', content_type: 'application/pdf', size_bytes: buf.length }).expect(201);
    const key = decodeURIComponent(init.body.upload_url.split('/dev-storage/')[1]);
    await request(app.getHttpServer()).put(`/dev-storage/${encodeURIComponent(key)}`).set('content-type', 'application/pdf').send(buf);
    await api(app, sv2).post(`/print-files/${init.body.file_id}/complete`).expect(200);
    await new Promise((res) => setTimeout(res, 300));
    const base = { file_id: init.body.file_id, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'BW' };
    const over = await api(app, sv2).post('/print-jobs/quote').send({ ...base, duplex: false }).expect(422);
    expect(over.body.code).toBe('INCIDENT_LIMIT_EXCEEDED');
    const q = await api(app, sv2).post('/print-jobs/quote').send({ ...base, duplex: true }).expect(200);
    expect(q.body.incident_mode).toBe(true);
    expect(q.body.total).toBe(0);
    const j = await api(app, sv2).post('/print-jobs', 'k-sc-1').send({ quote_id: q.body.quote_id }).expect(201);
    expect(j.body.status).toBe('HELD');
    await api(app, sv2).post('/print-jobs/release', 'k-sc-2').send({ printer_qr: 'SLP1.CS1-T1-01' }).expect(200);
    await noiBo(app).post('/internal/print-jobs/events').send({ events: [{ event_id: 'ev-sc', job_id: j.body.id, event_type: 'DONE', sheets: 4, occurred_at: new Date().toISOString() }] }).expect(200);
    const rep = await api(app, thuThu).get(`/admin/incidents/${incidentId}/report`).expect(200);
    expect(rep.body.totals.sheets).toBe(4);
  });

  it('tắt sự cố; API agent cũ không còn ở BE 1', async () => {
    await api(app, quanTri).post(`/admin/incidents/${incidentId}/end`).expect(201);
    await request(app.getHttpServer()).post('/agent/heartbeat').send({}).expect(404);
  });
});

describe('Dữ liệu cá nhân và thời hạn lưu', () => {
  it('bạn đọc xuất dữ liệu của mình, không có nội dung file', async () => {
    const r = await api(app, sv).get('/me/data-export').expect(200);
    expect(r.body.profile.student_code).toBe('22510423');
    expect(r.body.loans.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toContain('storage_key');
  });

  it('rút đồng ý: không mượn, không in; đồng ý lại thì mở', async () => {
    const lan = await dangNhap(app, 'lan.gv@truong.edu.vn');
    await api(app, lan).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
    await api(app, lan).post('/me/consents/withdraw').expect(200);
    const me = await api(app, lan).get('/me').expect(200);
    expect(me.body.can_print).toBe(false);
    expect(me.body.consent_required).toBe(true);
    await api(app, lan).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
    expect((await api(app, lan).get('/me')).body.can_borrow).toBe(true);
  });

  it('yêu cầu xóa: còn sách đang mượn thì chưa xóa được; hết nghĩa vụ thì ẩn danh hóa', async () => {
    const r = await api(app, sv).post('/me/data-requests').send({ kind: 'DELETE', reason: 'Tốt nghiệp' }).expect(201);
    await api(app, sv).post('/me/data-requests').send({ kind: 'DELETE' }).expect(409);
    await api(app, thuThu).get('/admin/data-requests').expect(403);
    const x = await api(app, quanTri).post(`/admin/data-requests/${r.body.id}/process`).send({ approve: true }).expect(409);
    expect(x.body.code).toBe('HAS_OBLIGATIONS');

    // bạn đọc mới, không còn nghĩa vụ → ẩn danh hóa được
    const moi = await dangNhap(app, 'moi.sv@truong.edu.vn');
    const r2 = await api(app, moi).post('/me/data-requests').send({ kind: 'DELETE' }).expect(201);
    await api(app, quanTri).post(`/admin/data-requests/${r2.body.id}/process`).send({ approve: true, note: 'Đã kiểm tra' }).expect(200);
    const u = await db.one(`SELECT * FROM app_user WHERE id = (SELECT user_id FROM data_request WHERE id = $1)`, [r2.body.id]);
    expect(u.status).toBe('ANONYMIZED');
    expect(u.email).toMatch(/@an-danh\.invalid$/);
    await request(app.getHttpServer()).post('/auth/dev-login').send({ email: 'moi.sv@truong.edu.vn' }).expect(200); // email cũ thành tài khoản mới
  });

  it('khóa/mở khóa thủ công bạn đọc', async () => {
    const id = (await db.one(`SELECT id FROM app_user WHERE student_code = '23510001'`)).id;
    await api(app, thuThu).post(`/admin/readers/${id}/lock`).send({ reason: 'Vi phạm nội quy phòng đọc' }).expect(200);
    expect((await api(app, sv2).get('/me')).body.can_print).toBe(false);
    await api(app, thuThu).post(`/admin/readers/${id}/unlock`).send({ reason: 'Hết thời hạn kỷ luật' }).expect(200);
  });

  it('job thời hạn lưu: cắt liên kết lịch sử mượn cũ, ẩn danh tài khoản tốt nghiệp lâu', async () => {
    const svc = app.get(DuLieuCaNhanService);
    await db.exec(`UPDATE loan SET returned_at = now() - interval '30 months' WHERE returned_at IS NOT NULL`);
    const lan = (await db.one(`SELECT id FROM app_user WHERE email = 'lan.gv@truong.edu.vn'`)).id;
    await db.exec(`UPDATE app_user SET status = 'GRADUATED', inactive_since = now() - interval '13 months' WHERE id = $1`, [lan]);
    const kq = await svc.apThoiHanLuu();
    expect(kq.loans_detached).toBeGreaterThan(0);
    expect(kq.accounts_anonymized).toBe(1);
    expect((await db.one(`SELECT count(*) AS n FROM loan WHERE returned_at IS NOT NULL AND user_id IS NOT NULL`)).n).toBe(0);
    expect((await db.one(`SELECT count(*) AS n FROM loan WHERE user_id IS NULL AND user_group IS NULL`)).n).toBe(0);
  });
});

describe('Nội bộ BE 2', () => {
  it('cần X-Service-Token', async () => {
    const uid = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
    await request(app.getHttpServer()).get(`/internal/users/${uid}`).expect(401);
    const r = await noiBo(app).get(`/internal/users/${uid}`).expect(200);
    expect(r.body.user_group).toBe('STUDENT');
  });
});
