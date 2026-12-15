/**
 * Hợp đồng gọi sang BE 2 (giá, ví, thanh toán, audit).
 * Hai bên tham chiếu nhau bằng mã (user_id, print_job_id, fine_id), không dùng khóa ngoại xuyên DB.
 * Mọi lệnh làm thay đổi tiền đều gửi Idempotency-Key để gọi lại không bị trừ hai lần.
 */
export interface BaoGiaYeuCau {
  userId: string;
  userGroup: string;
  paperSize: string;
  color: string;
  duplex: boolean;
  freeSheets: number;
  paidSheets: number;
}

export interface BaoGiaKetQua {
  priceSnapshotId: string;
  unitPrice: number;
  /** Tổng tiền phải trả cho phần paidSheets */
  total: number;
}

export interface SuKienAudit {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
}

/** Máy in do BE 2 quản lý (agent + adapter theo hãng). BE 1 chỉ cần biết đủ để chọn đúng lệnh. */
export interface MayIn {
  printerId: string;
  campusId: string;
  name: string;
  status: 'READY' | 'BUSY' | 'ERROR' | 'OFFLINE' | 'DISABLED';
  supportsColor: boolean;
  supportsA3: boolean;
}

export interface YeuCauThanhToan {
  userId: string;
  refType: 'PRINT_JOB' | 'FINE';
  refId: string;
  amount: number;
  description: string;
  idempotencyKey: string;
}

export interface PhieuThanhToan {
  paymentRef: string;
  /** Link mở app MoMo hoặc trang thanh toán */
  payUrl: string | null;
  /** Nội dung VietQR để app hiện mã */
  qrContent: string | null;
  expiresAt: string;
}

export interface Be2Client {
  baoGia(req: BaoGiaYeuCau): Promise<BaoGiaKetQua>;

  // ----- Thu theo từng lệnh (PAYMENT_MODE=PER_JOB, mặc định v1.1) -----
  /** Tạo giao dịch MoMo/VietQR cho một lệnh in hoặc khoản phạt. BE 2 báo kết quả về /internal/payments/... */
  taoThanhToan(req: YeuCauThanhToan): Promise<PhieuThanhToan>;
  /** Hoàn tiền về đúng phương thức đã trả (một phần hoặc toàn bộ). */
  hoanTien(req: { paymentRef: string; amount: number; reason: string; idempotencyKey: string }): Promise<{ refundRef: string }>;

  // ----- Ví nội bộ (PAYMENT_MODE=WALLET, khi có giấy phép NHNN) -----
  /** Giữ tạm tiền cho lệnh in. Ném Be2Error code INSUFFICIENT_FUNDS (402) nếu không đủ số dư. */
  giuTien(req: { userId: string; refType: 'PRINT_JOB'; refId: string; amount: number; idempotencyKey: string }): Promise<{ holdRef: string }>;
  /** Trừ thật theo số trang đã in; phần thừa BE 2 tự nhả. */
  truTien(holdRef: string, amount: number, idempotencyKey: string): Promise<void>;
  /** Nhả toàn bộ tiền đang giữ. */
  nhaTien(holdRef: string, idempotencyKey: string): Promise<void>;
  /** Thu tiền phạt từ ví (SQ-11). */
  thuPhat(req: { userId: string; fineId: string; amount: number; idempotencyKey: string }): Promise<{ paymentRef: string }>;

  // ----- Cổng máy in (agent thuộc BE 2) -----
  /** Tra máy in theo nội dung QR cố định dán trên máy. null nếu không có. */
  traCuuMayIn(maQr: string): Promise<MayIn | null>;
  /** Đẩy lệnh đã nhả xuống agent của máy. Idempotent theo idempotencyKey. */
  guiLenhToiMay(req: {
    printerId: string;
    jobId: string;
    jobCode: string;
    downloadUrl: string;
    sheets: number;
    options: { copies: number; paper_size: string; color: string; duplex: boolean; page_range: string | null };
    idempotencyKey: string;
  }): Promise<{ dispatchRef: string }>;

  /** Ghi nhật ký thao tác nhạy cảm (audit_log nằm ở BE 2). Không được làm hỏng nghiệp vụ nếu lỗi. */
  ghiAudit(ev: SuKienAudit): Promise<void>;
}

export const BE2_CLIENT = Symbol('BE2_CLIENT');

export class Be2Error extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
