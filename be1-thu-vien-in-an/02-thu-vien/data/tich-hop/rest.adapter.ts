import { KetQuaLuuThong, ThongTinBanDocNgoai, ThongTinBanSachNgoai, ThuVienNgoai, ThuVienNgoaiLoi } from './thu-vien-ngoai';

/**
 * Khung tích hợp qua REST API của phần mềm thư viện. ĐƯỜNG DẪN LÀ GIẢ ĐỊNH: sửa theo tài liệu API thật
 * khi biết trường dùng phần mềm nào (Koha có REST /api/v1, các phần mềm trong nước thường có API riêng).
 * Chỉ dùng khi phần mềm không bật SIP2 hoặc cần thêm dữ liệu SIP2 không có (danh mục, kiểm kê).
 */
export class RestAdapter implements ThuVienNgoai {
  readonly mode = 'REST' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {
    if (!baseUrl) throw new ThuVienNgoaiLoi('Thiếu ILS_REST_BASE_URL');
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (res.status >= 500) throw new ThuVienNgoaiLoi(`ILS trả lỗi ${res.status}`);
    return { ...json, ok: res.ok && json.ok !== false } as T;
  }

  muon(patron: string, barcode: string) {
    return this.call<KetQuaLuuThong>('POST', '/circulation/checkouts', { patron, barcode });
  }
  tra(barcode: string) {
    return this.call<KetQuaLuuThong>('POST', '/circulation/checkins', { barcode });
  }
  giaHan(patron: string, barcode: string) {
    return this.call<KetQuaLuuThong>('POST', '/circulation/renewals', { patron, barcode });
  }
  banSach(barcode: string) {
    return this.call<ThongTinBanSachNgoai>('GET', `/items/${encodeURIComponent(barcode)}`);
  }
  banDoc(patron: string) {
    return this.call<ThongTinBanDocNgoai>('GET', `/patrons/${encodeURIComponent(patron)}`);
  }
  ghiNhanTraPhi(patron: string, amount: number, txnId: string) {
    return this.call<KetQuaLuuThong>('POST', `/patrons/${encodeURIComponent(patron)}/payments`, { amount, txn_id: txnId });
  }
}
