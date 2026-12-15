import { INestApplication } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { Db } from '../src/chung/db';
import { Be2FakeClient } from '../src/chung/be2/be2.fake';
import { NhacHanJob } from '../02-thu-vien/domain/nhac-han.job';
import { LenhInService } from '../03-in-an/domain/lenh-in.service';
import { agent, api, dangNhap, dungApp } from './helpers';

jest.setTimeout(60_000);

let app: INestApplication;
let be2: Be2FakeClient;
let db: Db;
let sv: string, sv2: string, thuThu: string, quanTri: string;
let cs1: string, cs2: string;

async function pdf(pages: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  return Buffer.from(await d.save());
}

beforeAll(async () => {
  ({ app, be2 } = await dungApp());
  db = app.get(Db);
  sv = await dangNhap(app, 'anh.nm22@truong.edu.vn');
  sv2 = await dangNhap(app, 'binh.tv23@truong.edu.vn');
  thuThu = await dangNhap(app, 'thuthu.cs1@truong.edu.vn');
  quanTri = await dangNhap(app, 'quantri@truong.edu.vn');
  cs1 = (await db.one(`SELECT id FROM campus WHERE code = 'CS1'`)).id;
  cs2 = (await db.one(`SELECT id FROM campus WHERE code = 'CS2'`)).id;
});

afterAll(async () => {
  await app.close();
});

describe('01 Định danh và phân quyền', () => {
  it('hồ sơ, quyền, yêu cầu đồng ý dữ liệu', async () => {
    const r = await api(app, sv).get('/me').expect(200);
    expect(r.body.can_borrow).toBe(true);
    expect(r.body.consent_required).toBe(true);
    await api(app, sv).post('/me/consents').send({ consent_version: '2026-09' }).expect(201);
    expect((await api(app, sv).get('/me')).body.consent_required).toBe(false);
  });

  it('chưa đăng nhập → 401; sinh viên gọi API quản trị → 403', async () => {
    await request(app.getHttpServer()).get('/me').expect(401);
    await api(app, sv).get('/admin/readers?q=anh').expect(403);
    await api(app, thuThu).get('/admin/readers?q=anh').expect(200);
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

  it('tự mượn bằng mã vạch, gửi lại cùng Idempotency-Key không tạo loan thứ hai', async () => {
    const r1 = await api(app, sv).post('/loans', 'k-muon-1').send({ barcode: '0100500000', campus_id: cs1 }).expect(201);
    const r2 = await api(app, sv).post('/loans', 'k-muon-1').send({ barcode: '0100500000', campus_id: cs1 }).expect(201);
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
    const bal0 = be2.balances.get((await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id) ?? 50000;
    await api(app, sv).post(`/fines/${fines.body[0].id}/pay`, 'k-phat-1').expect(201);
    await api(app, sv).post(`/fines/${fines.body[0].id}/pay`, 'k-phat-2').expect(201); // bấm lại không trừ thêm
    const uid = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
    expect(be2.balances.get(uid)).toBe(bal0 - 3000);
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

describe('03 + 04 In ấn đầu cuối với agent', () => {
  let fileId: string;
  let jobId: string;
  let userId: string;
  let printerId: string;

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

  beforeAll(async () => {
    userId = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
    printerId = (await db.one('SELECT id FROM printer LIMIT 1')).id;
  });

  it('tải file, BE chuyển và đếm trang', async () => {
    const f = await taiFile(sv, 12);
    expect(f.status).toBe('READY');
    expect(f.page_count).toBe(12);
    fileId = f.id;
    // người khác sửa đường dẫn để xem file → 404
    await api(app, sv2).get(`/print-files/${fileId}`).expect(404);
  });

  it('xem giá tách phần miễn phí, gửi lệnh giữ tiền', async () => {
    const q = await api(app, sv).post('/print-jobs/quote').send({ file_id: fileId, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'BW', duplex: true }).expect(200);
    expect(q.body.sheets).toBe(6);
    expect(q.body.free_sheets).toBe(3);
    expect(q.body.paid_sheets).toBe(3);
    expect(q.body.total).toBe(3 * 750);
    const j = await api(app, sv).post('/print-jobs', 'k-in-1').send({ quote_id: q.body.quote_id }).expect(201);
    expect(j.body.status).toBe('HELD');
    jobId = j.body.id;
    const quota = await api(app, sv).get('/me/free-quota').expect(200);
    expect(quota.body.held).toBe(3);
    expect(quota.body.remaining).toBe(0);
    // dùng lại báo giá → 409
    await api(app, sv).post('/print-jobs', 'k-in-2').send({ quote_id: q.body.quote_id }).expect(409);
  });

  it('thủ thư xem lệnh nhưng không thấy tên file', async () => {
    const r = await api(app, thuThu).get(`/print-jobs/${jobId}`).expect(200);
    expect(r.body.original_name).toBeUndefined();
    expect((await api(app, sv).get(`/print-jobs/${jobId}`)).body.original_name).toBe('BaoCao.pdf');
  });

  it('tại máy: quét QR động → thấy lệnh; QR dùng lại bị từ chối', async () => {
    const qr = await api(app, sv).post('/me/qr-token').expect(201);
    const id = await agent(app).post('/agent/identify').send({ qr_payload: qr.body.qr_payload }).expect(200);
    expect(id.body.user.display_name).toBe('N. M. Anh');
    expect(id.body.jobs.map((j: any) => j.id)).toContain(jobId);
    await agent(app).post('/agent/identify').send({ qr_payload: qr.body.qr_payload }).expect(404);
  });

  it('nhả lệnh một lần, kẹt giấy sau 4 tờ: chỉ trừ 1 tờ tính tiền, file bị xóa', async () => {
    const rel = await agent(app).post(`/agent/jobs/${jobId}/release`).send({ printer_id: printerId, user_id: userId }).expect(200);
    expect(rel.body.download_url).toContain('/dev-storage/');
    await agent(app).post(`/agent/jobs/${jobId}/release`).send({ printer_id: printerId, user_id: userId }).expect(409);
    const now = Date.now();
    const ev = [
      { event_id: 'ev-1', job_id: jobId, event_type: 'PROGRESS', sheets: 2, occurred_at: new Date(now).toISOString() },
      { event_id: 'ev-2', job_id: jobId, event_type: 'JAM', sheets: 4, occurred_at: new Date(now + 1000).toISOString() },
    ];
    await agent(app).post('/agent/events').send({ events: ev }).expect(200);
    const dup = await agent(app).post('/agent/events').send({ events: ev }).expect(200);
    expect(dup.body.results.every((r: any) => r.reason === 'DUPLICATE')).toBe(true);
    const j = await db.one('SELECT * FROM print_job WHERE id = $1', [jobId]);
    expect(j.status).toBe('PARTIAL');
    expect(j.sheets_printed).toBe(4);
    expect(j.free_sheets_used).toBe(3);
    expect(j.amount_captured).toBe(750);
    expect(j.settlement).toBe('DONE');
    const hold = be2.holds.get(j.hold_ref)!;
    expect(hold.status).toBe('CAPTURED');
    expect(hold.captured).toBe(750);
    const q = await api(app, sv).get('/me/free-quota');
    expect(q.body.used).toBe(3);
    expect(q.body.held).toBe(0);
    await app.get(LenhInService); // giữ tham chiếu
  });

  it('không đủ số dư → 402, nạp thêm rồi giữ lại được', async () => {
    const f = await taiFile(sv2, 40);
    const q = await api(app, sv2).post('/print-jobs/quote').send({ file_id: f.id, campus_id: cs1, copies: 3, paper_size: 'A4', color: 'COLOR', duplex: false }).expect(200);
    expect(q.body.total).toBeGreaterThan(50_000);
    const r = await api(app, sv2).post('/print-jobs', 'k-in-3').send({ quote_id: q.body.quote_id }).expect(402);
    expect(r.body.code).toBe('INSUFFICIENT_FUNDS');
    const jid = r.body.details.job_id;
    const quota = await api(app, sv2).get('/me/free-quota');
    expect(quota.body.held).toBe(0); // nhả tờ miễn phí đã giữ
    const uid2 = (await db.one(`SELECT id FROM app_user WHERE student_code = '23510001'`)).id;
    const qr = await agent(app).post(`/agent/jobs/${jid}/topup-qr`).send({}).expect(200);
    expect(qr.body.qrContent).toBeTruthy();
    be2.balances.set(uid2, 1_000_000); // giả lập đã nạp
    const g = await agent(app).post(`/agent/jobs/${jid}/retry-hold`).expect(200);
    expect(g.body.status).toBe('HELD');
  });

  it('hai lệnh cùng lúc với một số dư: chỉ một lệnh giữ được tiền', async () => {
    const f = await taiFile(sv, 20);
    const body = { file_id: f.id, campus_id: cs1, copies: 2, paper_size: 'A4', color: 'COLOR', duplex: false };
    const uid = userId;
    be2.balances.set(uid, 100_000);
    const q1 = await api(app, sv).post('/print-jobs/quote').send(body).expect(200);
    const q2 = await api(app, sv).post('/print-jobs/quote').send(body).expect(200);
    expect(q1.body.total).toBe(80_000);
    const [a, b] = await Promise.all([
      api(app, sv).post('/print-jobs', 'k-dong-thoi-1').send({ quote_id: q1.body.quote_id }),
      api(app, sv).post('/print-jobs', 'k-dong-thoi-2').send({ quote_id: q2.body.quote_id }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 402]);
  });

  it('hủy lệnh: nhả tiền; lệnh quá hạn tự hủy và nhả tiền', async () => {
    const mine = await api(app, sv).get('/me/print-jobs?status=HELD').expect(200);
    const held = mine.body[0];
    await api(app, sv2).post(`/print-jobs/${held.id}/cancel`).expect(404);
    const c = await api(app, sv).post(`/print-jobs/${held.id}/cancel`).expect(200);
    expect(c.body.status).toBe('CANCELLED');
    const j = await db.one('SELECT hold_ref FROM print_job WHERE id = $1', [held.id]);
    expect(be2.holds.get(j.hold_ref)!.status).toBe('RELEASED');

    const other = await db.one(`SELECT id, hold_ref FROM print_job WHERE status = 'HELD' LIMIT 1`);
    await db.exec(`UPDATE print_job SET expires_at = now() - interval '1 minute' WHERE id = $1`, [other.id]);
    const n = await app.get(LenhInService).xuLyHetHan();
    expect(n).toBe(1);
    expect((await db.one('SELECT status FROM print_job WHERE id = $1', [other.id])).status).toBe('EXPIRED');
    expect(be2.holds.get(other.hold_ref)!.status).toBe('RELEASED');
  });

  it('BE 2 sập lúc trừ tiền: lệnh vẫn chốt, quyết toán chờ và gọi lại sau', async () => {
    const f = await taiFile(sv2, 2);
    const q = await api(app, sv2).post('/print-jobs/quote').send({ file_id: f.id, campus_id: cs1, copies: 1, paper_size: 'A4', color: 'COLOR', duplex: false }).expect(200);
    const j = await api(app, sv2).post('/print-jobs', 'k-in-5').send({ quote_id: q.body.quote_id }).expect(201);
    const uid2 = (await db.one(`SELECT id FROM app_user WHERE student_code = '23510001'`)).id;
    await agent(app).post(`/agent/jobs/${j.body.id}/release`).send({ printer_id: printerId, user_id: uid2 }).expect(200);
    be2.down = true;
    await agent(app).post('/agent/events').send({ events: [{ event_id: 'ev-x', job_id: j.body.id, event_type: 'DONE', sheets: 2, occurred_at: new Date().toISOString() }] }).expect(200);
    expect((await db.one('SELECT status, settlement FROM print_job WHERE id = $1', [j.body.id]))).toEqual({ status: 'COMPLETED', settlement: 'PENDING' });
    be2.down = false;
    await app.get(LenhInService).quyetToanTon();
    expect((await db.one('SELECT settlement FROM print_job WHERE id = $1', [j.body.id])).settlement).toBe('DONE');
  });
});

describe('04 Chế độ sự cố', () => {
  let incidentId: string;

  it('chỉ quản trị bật; khi bật, in miễn phí có hạn mức và không trừ tờ miễn phí tháng', async () => {
    await api(app, thuThu).post('/admin/incidents').send({ scope: 'CAMPUS', campus_id: cs1, reason: 'Mất kết nối cổng thanh toán' }).expect(403);
    const r = await api(app, quanTri).post('/admin/incidents').send({ scope: 'CAMPUS', campus_id: cs1, reason: 'Mất kết nối cổng thanh toán', per_user_sheet_limit: 5 }).expect(201);
    incidentId = r.body.id;
    expect((await api(app, sv).get(`/incidents/active?campus_id=${cs1}`)).body.id).toBe(incidentId);
    // tải file 8 trang, in 1 mặt = 8 tờ > hạn mức 5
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
    expect(j.body.incident_mode).toBe(true);
  });

  it('agent đồng bộ đợt bật bằng mã cục bộ, chống trùng event_id; báo cáo thất thu', async () => {
    const body = {
      incidents: [{
        local_id: 'loc-1', started_at: new Date(Date.now() - 7200_000).toISOString(), ended_at: new Date(Date.now() - 3600_000).toISOString(),
        reason: 'Server trung tâm sập',
        prints: [
          { event_id: 'inc-1', student_code: '22510423', sheets: 4, original_value: 2000, occurred_at: new Date(Date.now() - 5000_000).toISOString() },
          { event_id: 'inc-2', card_value: 'MG-0093381', sheets: 2, original_value: 1000, occurred_at: new Date(Date.now() - 4000_000).toISOString() },
          { event_id: 'inc-3', student_code: 'KHONG-CO', sheets: 1, occurred_at: new Date(Date.now() - 4000_000).toISOString() },
        ],
      }],
    };
    const r = await agent(app).post('/agent/incidents/sync').send(body).expect(200);
    expect(r.body.results[0].prints_applied).toBe(2);
    expect(r.body.results[0].prints_rejected).toHaveLength(1);
    const r2 = await agent(app).post('/agent/incidents/sync').send(body).expect(200);
    expect(r2.body.results[0].prints_duplicate).toBe(3 - 1);
    const rep = await api(app, thuThu).get(`/admin/incidents/${r.body.results[0].incident_id}/report`).expect(200);
    expect(rep.body.totals.sheets).toBe(6);
    expect(rep.body.totals.original_value).toBe(3000);
  });

  it('tắt sự cố; heartbeat trả mã cục bộ đã băm', async () => {
    await api(app, quanTri).post(`/admin/incidents/${incidentId}/end`).expect(201);
    const a = await api(app, quanTri).get(`/admin/agents?campus_id=${cs1}`).expect(200);
    await api(app, quanTri).put(`/admin/agents/${a.body[0].id}/local-code`).send({ code: '1234' }).expect(400);
    await api(app, quanTri).put(`/admin/agents/${a.body[0].id}/local-code`).send({ code: 'SuCoCS1-2026' }).expect(200);
    const hb = await agent(app).post('/agent/heartbeat').send({ version: '0.2.0' }).expect(200);
    expect(hb.body.incident).toBeNull();
    expect(hb.body.local_code_hash).toMatch(/^scrypt\$/);
  });

  it('agent sai khóa → 401', async () => {
    await request(app.getHttpServer()).post('/agent/heartbeat').set('Authorization', 'Agent 44e7dc39-f01c-5809-86f0-6e2e7541221a:sai').send({}).expect(401);
  });
});

describe('Nội bộ BE 2', () => {
  it('cần X-Service-Token', async () => {
    const uid = (await db.one(`SELECT id FROM app_user WHERE student_code = '22510423'`)).id;
    await request(app.getHttpServer()).get(`/internal/users/${uid}`).expect(401);
    const r = await request(app.getHttpServer()).get(`/internal/users/${uid}`).set('X-Service-Token', 'test-service-token').expect(200);
    expect(r.body.user_group).toBe('STUDENT');
  });

  it('hoàn tờ miễn phí khi in lỗi, chỉ một lần', async () => {
    const j = await db.one(`SELECT id FROM print_job WHERE free_sheets_used > 0 LIMIT 1`);
    const r = await request(app.getHttpServer()).post(`/internal/print-jobs/${j.id}/refund-free-sheets`).set('X-Service-Token', 'test-service-token').expect(200);
    expect(r.body.refunded_sheets).toBe(3);
    const r2 = await request(app.getHttpServer()).post(`/internal/print-jobs/${j.id}/refund-free-sheets`).set('X-Service-Token', 'test-service-token').expect(200);
    expect(r2.body.refunded_sheets).toBe(0);
  });
});
