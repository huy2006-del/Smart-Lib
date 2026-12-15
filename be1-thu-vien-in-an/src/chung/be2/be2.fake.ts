import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { BaoGiaKetQua, BaoGiaYeuCau, Be2Client, Be2Error, SuKienAudit } from './be2.client';

/**
 * BE 2 giả lập trong bộ nhớ, để BE 1 và FE chạy độc lập khi BE 2 chưa xong.
 * Giá mặc định: A4 đen trắng 500đ/tờ, màu 2.000đ, A3 gấp đôi, 2 mặt +50%. Mỗi ví mới có 50.000đ.
 */
export class Be2FakeClient implements Be2Client {
  private readonly log = new Logger('Be2Fake');
  readonly balances = new Map<string, number>();
  readonly holds = new Map<string, { userId: string; amount: number; status: 'ACTIVE' | 'CAPTURED' | 'RELEASED'; captured: number }>();
  readonly idem = new Map<string, unknown>();
  readonly audits: SuKienAudit[] = [];
  /** Đặt true để giả lập BE 2 sập */
  down = false;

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

  async taoQrNapTaiMay(r: { userId: string; amount: number }) {
    this.check();
    return { topupId: randomUUID(), qrContent: `00020101021238...SMARTLIB${r.amount}` };
  }

  async ghiAudit(ev: SuKienAudit) {
    this.audits.push(ev);
    this.log.debug(`audit ${ev.action} ${ev.targetType}:${ev.targetId}`);
  }
}
