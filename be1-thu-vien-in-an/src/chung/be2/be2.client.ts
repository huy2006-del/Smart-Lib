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

export interface Be2Client {
  baoGia(req: BaoGiaYeuCau): Promise<BaoGiaKetQua>;
  /** Giữ tạm tiền cho lệnh in. Ném Be2Error code INSUFFICIENT_FUNDS (402) nếu không đủ số dư. */
  giuTien(req: { userId: string; refType: 'PRINT_JOB'; refId: string; amount: number; idempotencyKey: string }): Promise<{ holdRef: string }>;
  /** Trừ thật theo số trang đã in; phần thừa BE 2 tự nhả. */
  truTien(holdRef: string, amount: number, idempotencyKey: string): Promise<void>;
  /** Nhả toàn bộ tiền đang giữ. */
  nhaTien(holdRef: string, idempotencyKey: string): Promise<void>;
  /** Thu tiền phạt từ ví (SQ-11). */
  thuPhat(req: { userId: string; fineId: string; amount: number; idempotencyKey: string }): Promise<{ paymentRef: string }>;
  /** Tạo QR nạp tiền tại máy (UC-15). */
  taoQrNapTaiMay(req: { userId: string; amount: number }): Promise<{ topupId: string; qrContent: string }>;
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
