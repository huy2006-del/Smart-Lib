/**
 * Cổng tích hợp phần mềm thư viện hiện có của trường (BRD v1.1 mục 4: tích hợp, không thay thế).
 * Phần mềm thư viện là nguồn đúng cho danh mục, lượt mượn, hạn trả và phí phạt khi tích hợp.
 * BE 1 giữ bản sao (mirror) để app tra cứu nhanh, nhắc hạn, thống kê và trợ lý AI.
 *
 * Chọn qua ILS_MODE: NONE (BE 1 tự quản, dùng khi dev hoặc trường không có phần mềm), SIP2, REST.
 */
export interface KetQuaLuuThong {
  ok: boolean;
  /** Hạn trả YYYY-MM-DD theo phần mềm thư viện */
  dueDate?: string;
  titleName?: string;
  /** Câu thông báo của phần mềm thư viện (AF), hiện cho người dùng khi bị từ chối */
  message?: string;
}

export interface ThongTinBanDocNgoai {
  valid: boolean;
  /** Bị chặn mượn ở phần mềm thư viện */
  blocked: boolean;
  /** Tổng phí/phạt còn nợ (VND) */
  feeAmount: number;
  message?: string;
}

export interface ThongTinBanSachNgoai {
  found: boolean;
  titleName?: string;
  /** Mã trạng thái lưu thông SIP2 (03 = có sẵn, 04 = đang mượn...) */
  circulationStatus?: string;
  dueDate?: string;
}

export interface ThuVienNgoai {
  readonly mode: 'NONE' | 'SIP2' | 'REST' | 'CUSTOM';
  muon(patronId: string, barcode: string): Promise<KetQuaLuuThong>;
  tra(barcode: string): Promise<KetQuaLuuThong>;
  giaHan(patronId: string, barcode: string): Promise<KetQuaLuuThong>;
  banSach(barcode: string): Promise<ThongTinBanSachNgoai>;
  banDoc(patronId: string): Promise<ThongTinBanDocNgoai>;
  /** Ghi nhận đã thu phí qua app (SIP2 Fee Paid) để phần mềm thư viện trừ nợ */
  ghiNhanTraPhi(patronId: string, amount: number, txnId: string): Promise<KetQuaLuuThong>;
}

export const THU_VIEN_NGOAI = Symbol('THU_VIEN_NGOAI');

export class ThuVienNgoaiLoi extends Error {}

/** ILS_MODE=NONE: không tích hợp, mọi lời gọi là lỗi lập trình */
export class KhongTichHop implements ThuVienNgoai {
  readonly mode = 'NONE' as const;
  private loi(): never {
    throw new ThuVienNgoaiLoi('Chưa bật tích hợp phần mềm thư viện (ILS_MODE=NONE)');
  }
  muon(): Promise<KetQuaLuuThong> { return this.loi(); }
  tra(): Promise<KetQuaLuuThong> { return this.loi(); }
  giaHan(): Promise<KetQuaLuuThong> { return this.loi(); }
  banSach(): Promise<ThongTinBanSachNgoai> { return this.loi(); }
  banDoc(): Promise<ThongTinBanDocNgoai> { return this.loi(); }
  ghiNhanTraPhi(): Promise<KetQuaLuuThong> { return this.loi(); }
}
