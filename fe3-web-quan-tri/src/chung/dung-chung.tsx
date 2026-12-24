/** Phần dùng chung cho các màn quản trị: chọn cơ sở, báo lỗi/thành công, định dạng tiền và ngày. */
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { goi, LoiApi, phienHienTai } from './api'

export interface CoSo {
  id: string
  code: string
  name: string
  is_pilot: boolean
  self_service_networks: string[]
}

const KHOA_CO_SO = 'smartlib.co-so'

/** Danh sách cơ sở và cơ sở đang làm việc (nhớ giữa các màn). */
export function useCoSo() {
  const [ds, setDs] = useState<CoSo[]>([])
  const [chon, setChonState] = useState(() => localStorage.getItem(KHOA_CO_SO) ?? '')
  const taiLai = useCallback(async () => {
    let c = await goi<CoSo[]>('/campuses')
    // Thủ thư chỉ thấy cơ sở được gán (BE vẫn là nơi kiểm quyền)
    if (phienHienTai()?.role === 'LIBRARIAN') {
      const { campus_ids } = await goi<{ campus_ids: string[] }>('/me')
      c = c.filter((k) => campus_ids.includes(k.id))
    }
    setDs(c)
    setChonState((x) => (c.some((k) => k.id === x) ? x : (c[0]?.id ?? '')))
  }, [])
  useEffect(() => {
    taiLai()
  }, [taiLai])
  const setChon = (id: string) => {
    localStorage.setItem(KHOA_CO_SO, id)
    setChonState(id)
  }
  return { ds, chon, setChon, taiLai, ten: (id: string | null) => ds.find((c) => c.id === id)?.name ?? '' }
}

export function ChonCoSo({ coSo }: { coSo: ReturnType<typeof useCoSo> }) {
  return (
    <select aria-label="Cơ sở" value={coSo.chon} onChange={(e) => coSo.setChon(e.target.value)}>
      {coSo.ds.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}

/** Chạy một thao tác gọi API, giữ thông báo lỗi hoặc thành công để hiện cho người dùng. */
export function useThaoTac() {
  const [loi, setLoi] = useState<string | null>(null)
  const [xong, setXong] = useState<string | null>(null)
  const [dangChay, setDangChay] = useState(false)
  const lam = useCallback(async <T,>(fn: () => Promise<T>, thongBao?: (kq: T) => string): Promise<T | undefined> => {
    setLoi(null)
    setXong(null)
    setDangChay(true)
    try {
      const kq = await fn()
      if (thongBao) setXong(thongBao(kq))
      return kq
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
      return undefined
    } finally {
      setDangChay(false)
    }
  }, [])
  return { loi, xong, dangChay, lam }
}

export function ThongBao({ t }: { t: { loi: string | null; xong: string | null } }) {
  return (
    <>
      {t.loi && (
        <p role="alert" className="loi">
          {t.loi}
        </p>
      )}
      {t.xong && (
        <p role="status" className="xong">
          {t.xong}
        </p>
      )}
    </>
  )
}

export const tien = (n: number | null | undefined) => `${(n ?? 0).toLocaleString('vi-VN')} đ`
export const ngay = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('vi-VN') : '')
export const ngayGio = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN') : '')
/** yyyy-mm-dd theo giờ máy, dùng cho ô chọn ngày. */
export const ngayIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function Nhan({ loai, children }: { loai: 'tot' | 'xau' | 'cho' | 'thuong'; children: ReactNode }) {
  return <span className={`nhan nhan-${loai}`}>{children}</span>
}
