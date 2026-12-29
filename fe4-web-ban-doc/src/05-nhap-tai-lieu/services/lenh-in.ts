/** API lệnh in của bạn đọc ở BE 1 (UC-16). */
import { goi } from '../../chung/api'

export type TrangThai =
  | 'AWAITING_PAYMENT'
  | 'PENDING_HOLD'
  | 'HOLD_FAILED'
  | 'HELD'
  | 'RELEASED'
  | 'PRINTING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'CANCELLED'
  | 'EXPIRED'

export interface LenhIn {
  id: string
  code: string
  status: TrangThai
  status_reason: string | null
  campus_id: string
  file_id: string
  original_name: string | null
  copies: number
  paper_size: string
  color: 'BW' | 'COLOR'
  duplex: boolean
  page_range: string | null
  sheets_planned: number
  sheets_printed: number
  free_sheets_held: number
  free_sheets_used: number
  amount_held: number
  amount_captured: number
  amount_paid: number
  amount_refunded: number
  payment_mode: 'PER_JOB' | 'WALLET'
  printer_name: string | null
  incident_mode: boolean
  expires_at: string | null
  finished_at: string | null
  created_at: string
}

export interface SuKien {
  event_id: string
  event_type: 'RELEASED' | 'PROGRESS' | 'JAM' | 'OUT_OF_TONER' | 'ERROR' | 'DONE'
  sheets: number
  detail: string | null
  occurred_at: string
}

export const layLenhIn = () => goi<LenhIn[]>('/me/print-jobs')
/** Nhận cả id lẫn mã P-xxxxx. */
export const layChiTietLenh = (id: string) => goi<LenhIn & { events: SuKien[] }>(`/print-jobs/${encodeURIComponent(id)}`)
export const layCoSo = () => goi<{ id: string; name: string }[]>('/campuses')

type Loai = 'success' | 'warning' | 'danger' | 'info' | 'neutral'
export const TRANG_THAI: Record<TrangThai, { ten: string; loai: Loai; xong?: true }> = {
  AWAITING_PAYMENT: { ten: 'Chờ thanh toán', loai: 'warning' },
  PENDING_HOLD: { ten: 'Đang giữ tiền', loai: 'info' },
  HOLD_FAILED: { ten: 'Chưa giữ được tiền', loai: 'warning' },
  HELD: { ten: 'Sẵn sàng in', loai: 'success' },
  RELEASED: { ten: 'Đã gửi tới máy', loai: 'info' },
  PRINTING: { ten: 'Đang in', loai: 'info' },
  COMPLETED: { ten: 'Đã in xong', loai: 'success', xong: true },
  PARTIAL: { ten: 'In dở', loai: 'danger', xong: true },
  CANCELLED: { ten: 'Đã hủy', loai: 'neutral', xong: true },
  EXPIRED: { ten: 'Đã hết hạn', loai: 'neutral', xong: true },
}
