/** Phân quyền theo API BE 1, không gọi API của ô bị ẩn. */
export type VaiTroTongQuan = 'ADMIN' | 'LIBRARIAN' | 'SUPPORT_L2' | 'ACCOUNTANT'
export type ChiSo = 'muon' | 'tra' | 'in' | 'qua-han' | 'treo' | 'su-co'

export const VAI_TRO_TONG_QUAN: readonly VaiTroTongQuan[] = ['ADMIN', 'LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT']

export function cacChiSo(vaiTro: VaiTroTongQuan): ChiSo[] {
  const thuVien = vaiTro === 'ADMIN' || vaiTro === 'LIBRARIAN'
  return [
    ...(thuVien ? (['muon', 'tra'] as const) : []),
    'in',
    ...(thuVien ? (['qua-han'] as const) : []),
    ...(vaiTro !== 'ACCOUNTANT' ? (['treo'] as const) : []),
    'su-co',
  ]
}

export function docSoLuong(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Máy chủ trả số liệu không hợp lệ.')
  }
  return value
}

export function docDanhSach(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Máy chủ trả danh sách không hợp lệ.')
  return value
}

export function demLenhTreo(value: unknown, campus: string): number {
  return docDanhSach(value).filter((x) => {
    if (!x || typeof x !== 'object' || !('campus_id' in x) || typeof x.campus_id !== 'string') {
      throw new Error('Dữ liệu lệnh treo không hợp lệ.')
    }
    return x.campus_id === campus
  }).length
}

export function demSuCoMo(value: unknown, thoiDiem = Date.now()): number {
  return docDanhSach(value).filter((x) => {
    if (!x || typeof x !== 'object' || !('ended_at' in x) || !('auto_end_at' in x) ||
      (x.ended_at !== null && typeof x.ended_at !== 'string') ||
      typeof x.auto_end_at !== 'string' || !Number.isFinite(Date.parse(x.auto_end_at))) {
      throw new Error('Dữ liệu sự cố không hợp lệ.')
    }
    return x.ended_at === null && Date.parse(x.auto_end_at) > thoiDiem
  }).length
}
