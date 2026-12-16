import { KetQuaLuuThong, ThongTinBanDocNgoai, ThongTinBanSachNgoai, ThuVienNgoai, ThuVienNgoaiLoi } from './thu-vien-ngoai';

/**
 * CHỖ ĐỂ TÍCH HỢP PHẦN MỀM THƯ VIỆN RIÊNG CỦA TRƯỜNG (ILS_MODE=CUSTOM).
 *
 * Trường dùng phần mềm tự viết, chưa rõ giao thức (16/12/2026). File này là khung để BE 1 tự nối khi có tài liệu:
 * chỉ cần viết thân 6 hàm dưới đây, phần còn lại của BE 1 (tự mượn, tự trả, gia hạn, thu phí, bản sao lượt mượn,
 * nhắc hạn, chặn API quầy bằng 409 MANAGED_BY_ILS) đã chạy sẵn và đã có test với phần mềm giả lập.
 *
 * Quy ước:
 * - patronId luôn là MÃ SỐ SINH VIÊN (app_user.student_code), không dùng số thẻ.
 * - Phần mềm từ chối nghiệp vụ (vượt số cuốn, sách đọc tại chỗ, đang nợ phí...) → trả { ok: false, message }.
 *   message hiện thẳng cho bạn đọc, viết tiếng Việt.
 * - Lỗi kỹ thuật (mất kết nối, 5xx, hết thời gian) → throw ThuVienNgoaiLoi. BE 1 trả 503 ILS_UNAVAILABLE cho app.
 * - dueDate dạng YYYY-MM-DD theo giờ Việt Nam.
 * - Gọi lặp cùng tham số phải an toàn: muon() cho sách bạn đọc đó đang mượn nên trả ok: true với hạn cũ,
 *   vì BE 1 có thể gọi lại khi mạng chập chờn.
 * - Thời gian chờ mỗi lời gọi tối đa 8 giây.
 *
 * Kiểm tra: copy test/tich-hop-thu-vien.e2e.spec.ts, thay ThuVienGia bằng PhanMemRiengAdapter trỏ tới máy chủ thử.
 */
export class PhanMemRiengAdapter implements ThuVienNgoai {
  readonly mode = 'CUSTOM' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private chuaLam(ham: string): never {
    throw new ThuVienNgoaiLoi(`Chưa viết tích hợp phần mềm thư viện riêng: ${ham} (02-thu-vien/data/tich-hop/phan-mem-rieng.adapter.ts)`);
  }

  /** Mượn cuốn có mã vạch barcode cho bạn đọc patronId. Trả hạn trả do phần mềm tính. */
  async muon(patronId: string, barcode: string): Promise<KetQuaLuuThong> {
    return this.chuaLam('muon');
  }

  /** Trả cuốn có mã vạch barcode. Trả ok: false nếu sách không đang được mượn. */
  async tra(barcode: string): Promise<KetQuaLuuThong> {
    return this.chuaLam('tra');
  }

  /** Gia hạn. Trả dueDate mới, hoặc ok: false kèm lý do (có người đặt trước, hết lượt gia hạn...). */
  async giaHan(patronId: string, barcode: string): Promise<KetQuaLuuThong> {
    return this.chuaLam('giaHan');
  }

  /** Thông tin bản sách theo mã vạch: có tồn tại không, tên sách, đang mượn hay có sẵn. */
  async banSach(barcode: string): Promise<ThongTinBanSachNgoai> {
    return this.chuaLam('banSach');
  }

  /** Thông tin bạn đọc: có trong phần mềm không, có bị chặn mượn không, tổng phí còn nợ (VND). */
  async banDoc(patronId: string): Promise<ThongTinBanDocNgoai> {
    return this.chuaLam('banDoc');
  }

  /** Báo phần mềm thư viện: bạn đọc đã trả amount đồng qua app (MoMo/VietQR), txnId để chống ghi trùng. */
  async ghiNhanTraPhi(patronId: string, amount: number, txnId: string): Promise<KetQuaLuuThong> {
    return this.chuaLam('ghiNhanTraPhi');
  }
}
