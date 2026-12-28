/** API BE 1 dùng cho phần tài khoản bạn đọc (UC-02, 07, 08, 10, 17). */
import { goi } from '../../chung/api'

export interface HoSo {
  user: { id: string; full_name: string; student_code: string | null; email: string; status: string }
  can_borrow: boolean
  borrow_block_reasons: string[]
  consent_required: boolean
  consent_version: string
}

export interface LuotMuon {
  id: string
  title_id: string
  title_name: string
  authors: string | null
  barcode: string
  campus_id: string
  borrowed_at: string
  due_date: string
  renew_count: number
  max_renewals: number
  overdue: boolean
}

export interface DatTruoc {
  id: string
  title_id: string
  title_name: string
  pickup_campus_id: string
  status: 'WAITING' | 'READY' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED'
  hold_until: string | null
  created_at: string
  queue_position: number | null
}

export interface DauSach {
  id: string
  name: string
  authors: string | null
  material_type: string
  available_copies: number
  total_copies: number
}

export interface TonKho {
  campus_id: string
  name: string
  total: number
  available: number
  earliest_due: string | null
}

export interface ChiTietSach extends Pick<DauSach, 'id' | 'name' | 'authors' | 'material_type'> {
  availability: TonKho[]
}

export interface KhoanPhat {
  id: string
  loan_id: string | null
  fine_type: 'OVERDUE' | 'LOST' | 'DAMAGED' | 'ILS_BALANCE'
  amount: number
  status: 'UNPAID' | 'PAID' | 'WAIVED'
  payment_ref: string | null
  note: string | null
  title_name: string | null
  due_date: string | null
  returned_at: string | null
  created_at: string
  updated_at: string
}

export interface PhieuThanhToan {
  payment_ref: string
  pay_url: string | null
  qr_content: string | null
  expires_at: string
}

const post = <T>(path: string, body?: unknown, khoaChongTrung?: string) => goi<T>(path, { method: 'POST', body, khoaChongTrung })

export const layHoSo = () => goi<HoSo>('/me')
export const dongY = (phienBan: string) => post('/me/consents', { consent_version: phienBan })

export const layDangMuon = () => goi<LuotMuon[]>('/me/loans?status=open')
export const giaHan = (id: string) => post<{ due_date: string }>(`/loans/${id}/renew`)

export const layDatTruoc = () => goi<DatTruoc[]>('/me/reservations')
export const datTruoc = (sach: string, coSo: string) =>
  post<DatTruoc>('/reservations', { title_id: sach, pickup_campus_id: coSo })
export const huyDatTruoc = (id: string) => goi(`/reservations/${id}`, { method: 'DELETE' })

export const timSach = (q: string) => goi<{ items: DauSach[] }>(`/titles?size=10&q=${encodeURIComponent(q)}`)
export const laySach = (id: string) => goi<ChiTietSach>(`/titles/${encodeURIComponent(id)}`)

export const layPhat = () => goi<KhoanPhat[]>('/me/fines')
/** PER_JOB: trả kèm `payment` để bạn đọc quét / mở MoMo. WALLET hoặc đã trả trước đó: `status` là PAID, không có `payment`. */
export const traPhat = (id: string, khoa: string) => post<KhoanPhat & { payment?: PhieuThanhToan }>(`/fines/${id}/pay`, undefined, khoa)

export const layCoSo = () => goi<{ id: string; name: string }[]>('/campuses')
