import { Logger } from '@nestjs/common';
import { BaoGiaKetQua, BaoGiaYeuCau, Be2Client, Be2Error, MayIn, PhieuThanhToan, SuKienAudit, YeuCauThanhToan } from './be2.client';

/**
 * Gọi BE 2 qua HTTP. Đường dẫn theo sơ đồ tuần tự SQ-03, SQ-04, SQ-05, SQ-06, SQ-07, SQ-11 (bản v1.1).
 * Khi BE 2 chốt OpenAPI, chỉ cần sửa file này.
 */
export class Be2HttpClient implements Be2Client {
  private readonly log = new Logger('Be2Http');

  constructor(
    private readonly baseUrl: string,
    private readonly serviceToken: string,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown, idemKey?: string): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-service-token': this.serviceToken };
    if (idemKey) headers['idempotency-key'] = idemKey;
    const res = await fetch(this.baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Be2Error(res.status, json.code ?? 'BE2_ERROR', json.message ?? `BE 2 trả lỗi ${res.status}`);
    return json as T;
  }

  baoGia(req: BaoGiaYeuCau) {
    return this.call<BaoGiaKetQua>('POST', '/prices/quote', req);
  }
  giuTien(req: { userId: string; refType: 'PRINT_JOB'; refId: string; amount: number; idempotencyKey: string }) {
    const { idempotencyKey, ...body } = req;
    return this.call<{ holdRef: string }>('POST', '/wallet/holds', body, idempotencyKey);
  }
  async truTien(holdRef: string, amount: number, idempotencyKey: string) {
    await this.call('POST', `/wallet/holds/${encodeURIComponent(holdRef)}/capture`, { amount }, idempotencyKey);
  }
  async nhaTien(holdRef: string, idempotencyKey: string) {
    await this.call('POST', `/wallet/holds/${encodeURIComponent(holdRef)}/release`, {}, idempotencyKey);
  }
  thuPhat(req: { userId: string; fineId: string; amount: number; idempotencyKey: string }) {
    const { idempotencyKey, ...body } = req;
    return this.call<{ paymentRef: string }>('POST', '/wallet/charges', { ...body, refType: 'FINE', refId: req.fineId }, idempotencyKey);
  }
  taoThanhToan(req: YeuCauThanhToan) {
    const { idempotencyKey, ...body } = req;
    return this.call<PhieuThanhToan>('POST', '/payments', body, idempotencyKey);
  }
  hoanTien(req: { paymentRef: string; amount: number; reason: string; idempotencyKey: string }) {
    const { idempotencyKey, paymentRef, ...body } = req;
    return this.call<{ refundRef: string }>('POST', `/payments/${encodeURIComponent(paymentRef)}/refunds`, body, idempotencyKey);
  }
  async traCuuMayIn(maQr: string) {
    try {
      return await this.call<MayIn>('GET', `/printers/by-qr/${encodeURIComponent(maQr)}`);
    } catch (e) {
      if (e instanceof Be2Error && e.status === 404) return null;
      throw e;
    }
  }
  guiLenhToiMay(req: Parameters<Be2Client['guiLenhToiMay']>[0]) {
    const { idempotencyKey, printerId, ...body } = req;
    return this.call<{ dispatchRef: string }>('POST', `/printers/${encodeURIComponent(printerId)}/jobs`, body, idempotencyKey);
  }
  async ghiAudit(ev: SuKienAudit) {
    try {
      await this.call('POST', '/audit-logs', ev);
    } catch (e) {
      // Không chặn nghiệp vụ; log lại để gửi bù
      this.log.error(`Ghi audit thất bại: ${JSON.stringify(ev)} – ${(e as Error).message}`);
    }
  }
}
