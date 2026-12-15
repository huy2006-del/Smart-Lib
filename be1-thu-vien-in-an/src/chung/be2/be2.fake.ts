import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { BaoGiaKetQua, BaoGiaYeuCau, Be2Client, Be2Error, MayIn, PhieuThanhToan, SuKienAudit, YeuCauThanhToan } from './be2.client';

/** Máy in mẫu của BE 2 giả lập: QR dán trên máy → máy */
export const MAY_IN_MAU: Record<string, Omit<MayIn, 'campusId'> & { campusCode: string }> = {
  'SLP1.CS1-T1-01': { printerId: 'prn-cs1-t1-01', campusCode: 'CS1', name: 'Tầng 1 · Máy 01', status: 'READY', supportsColor: true, supportsA3: true },
  'SLP1.CS1-T2-02': { printerId: 'prn-cs1-t2-02', campusCode: 'CS1', name: 'Tầng 2 · Máy 02 (đen trắng)', status: 'READY', supportsColor: false, supportsA3: false },
};

/**
 * BE 2 giả lập trong bộ nhớ, để BE 1 và FE chạy độc lập khi BE 2 chưa xong.
 * Giá mặc định: A4 đen trắng 500đ/tờ, màu 2.000đ, A3 gấp đôi, 2 mặt +50%. Mỗi ví mới có 50.000đ.
 */
export class Be2FakeClient implements Be2Client {
  private readonly log = new Logger('Be2Fake');
  readonly balances = new Map<string, number>();
  readonly holds = new Map<string, { userId: string; amount: number; status: 'ACTIVE' | 'CAPTURED' | 'RELEASED'; captured: number }>();
  readonly payments = new Map<string, YeuCauThanhToan & { paymentRef: string }>();
  readonly refunds: { paymentRef: string; amount: number; reason: string; refundRef: string }[] = [];
  readonly dispatched: { printerId: string; jobId: string; downloadUrl: string }[] = [];
  readonly idem = new Map<string, unknown>();
  readonly audits: SuKienAudit[] = [];
  /** campus code → id, BE 1 nạp khi khởi động test để máy mẫu trả đúng campus_id */
  campusIds = new Map<string, string>();
  /** Đặt true để giả lập BE 2 sập */
  down = false;
  /** Đặt true để giả lập agent không nhận lệnh */
  dispatchFails = false;

  constructor(private readonly startingBalance = 50_000) {}

  private check() {
    if (this.down) throw new Be2Error(503, 'BE2_UNAVAILABLE', 'BE 2 không phản hồi');
  }
  private balance(userId: string) {
    if (!this.balances.has(userId)) this.balances.set(userId, this.startingBalance);
    return this.balances.get(userId)!;
  }

  async baoGia(r: BaoGiaYeuCau): Promise<BaoGiaKetQua> {
    this.check();
    let unit = r.color === 'COLOR' ? 2000 : 500;
    if (r.paperSize === 'A3') unit *= 2;
    if (r.duplex) unit = Math.round(unit * 1.5);
    if (r.userGroup !== 'STUDENT') unit = Math.round(unit * 1.2);
    return { priceSnapshotId: 'ps_' + randomUUID(), unitPrice: unit, total: unit * r.paidSheets };
  }

  async taoThanhToan(r: YeuCauThanhToan): Promise<PhieuThanhToan> {
    this.check();
    const k = 'pay:' + r.idempotencyKey;
    if (this.idem.has(k)) return this.idem.get(k) as PhieuThanhToan;
    const paymentRef = 'pay_' + randomUUID();
    this.payments.set(paymentRef, { ...r, paymentRef });
    const res: PhieuThanhToan = {
      paymentRef,
      payUrl: `https://test-payment.momo.vn/pay/${paymentRef}`,
      qrContent: `00020101021238570010A000000727SMARTLIB${r.amount}`,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    this.idem.set(k, res);
    return res;
  }

  async hoanTien(r: { paymentRef: string; amount: number; reason: string; idempotencyKey: string }) {
    this.check();
    const k = 'refund:' + r.idempotencyKey;
    if (this.idem.has(k)) return this.idem.get(k) as { refundRef: string };
    const p = this.payments.get(r.paymentRef);
    if (!p) throw new Be2Error(404, 'PAYMENT_NOT_FOUND', 'Không có giao dịch');
    const res = { refundRef: 'rf_' + randomUUID() };
    this.refunds.push({ paymentRef: r.paymentRef, amount: r.amount, reason: r.reason, refundRef: res.refundRef });
    this.idem.set(k, res);
    return res;
  }

  async giuTien(r: { userId: string; refId: string; amount: number; idempotencyKey: string }) {
    this.check();
    const k = 'hold:' + r.idempotencyKey;
    if (this.idem.has(k)) return this.idem.get(k) as { holdRef: string };
    const held = [...this.holds.values()].filter((h) => h.userId === r.userId && h.status === 'ACTIVE').reduce((s, h) => s + h.amount, 0);
    if (this.balance(r.userId) - held < r.amount) throw new Be2Error(402, 'INSUFFICIENT_FUNDS', 'Số dư ví không đủ');
    const holdRef = 'hold_' + randomUUID();
    this.holds.set(holdRef, { userId: r.userId, amount: r.amount, status: 'ACTIVE', captured: 0 });
    const res = { holdRef };
    this.idem.set(k, res);
    return res;
  }

  async truTien(holdRef: string, amount: number, idempotencyKey: string) {
    this.check();
    if (this.idem.has('cap:' + idempotencyKey)) return;
    const h = this.holds.get(holdRef);
    if (!h || h.status !== 'ACTIVE') throw new Be2Error(409, 'HOLD_NOT_ACTIVE', 'Khoản giữ không còn hiệu lực');
    if (amount > h.amount) throw new Be2Error(422, 'CAPTURE_EXCEEDS_HOLD', 'Số tiền trừ vượt số đã giữ');
    this.balances.set(h.userId, this.balance(h.userId) - amount);
    h.captured = amount;
    h.status = 'CAPTURED';
    this.idem.set('cap:' + idempotencyKey, true);
  }

  async nhaTien(holdRef: string, idempotencyKey: string) {
    this.check();
    if (this.idem.has('rel:' + idempotencyKey)) return;
    const h = this.holds.get(holdRef);
    if (h && h.status === 'ACTIVE') h.status = 'RELEASED';
    this.idem.set('rel:' + idempotencyKey, true);
  }

  async thuPhat(r: { userId: string; fineId: string; amount: number; idempotencyKey: string }) {
    this.check();
    const k = 'fine:' + r.idempotencyKey;
    if (this.idem.has(k)) return this.idem.get(k) as { paymentRef: string };
    if (this.balance(r.userId) < r.amount) throw new Be2Error(402, 'INSUFFICIENT_FUNDS', 'Số dư ví không đủ');
    this.balances.set(r.userId, this.balance(r.userId) - r.amount);
    const res = { paymentRef: 'le_' + randomUUID() };
    this.idem.set(k, res);
    return res;
  }

  async traCuuMayIn(maQr: string): Promise<MayIn | null> {
    this.check();
    const m = MAY_IN_MAU[maQr];
    if (!m) return null;
    const { campusCode, ...rest } = m;
    return { ...rest, campusId: this.campusIds.get(campusCode) ?? campusCode };
  }

  async guiLenhToiMay(r: { printerId: string; jobId: string; downloadUrl: string; idempotencyKey: string }) {
    this.check();
    if (this.dispatchFails) throw new Be2Error(503, 'AGENT_OFFLINE', 'Agent của máy đang mất kết nối');
    const k = 'dispatch:' + r.idempotencyKey;
    if (this.idem.has(k)) return this.idem.get(k) as { dispatchRef: string };
    this.dispatched.push({ printerId: r.printerId, jobId: r.jobId, downloadUrl: r.downloadUrl });
    const res = { dispatchRef: 'dsp_' + randomUUID() };
    this.idem.set(k, res);
    return res;
  }

  async ghiAudit(ev: SuKienAudit) {
    this.audits.push(ev);
    this.log.debug(`audit ${ev.action} ${ev.targetType}:${ev.targetId}`);
  }
}
