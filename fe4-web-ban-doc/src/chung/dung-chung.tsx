/** Phần dùng chung: icon, tải dữ liệu, báo kết quả, hộp thoại, định dạng tiền và ngày. */
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { LoiApi } from './api'

/** Icon nét 2px theo bộ mẫu giao diện (Lucide, MIT). */
const ICON = {
  mayIn: 'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11.5h1',
  book: 'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z',
  lich: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M16 2v4 M8 2v4 M3 10h18',
  vi: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1 M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  khien: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  dongHo: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 6v6l4 2',
  canhBao: 'm21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3 M12 9v4 M12 17h.01',
  tin: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 16v-4 M12 8h.01',
  tich: 'M20 6 9 17l-5-5',
  x: 'M18 6 6 18 M6 6l12 12',
  tim: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.3-4.3',
  thuVien: 'm16 6 4 14 M12 6v14 M8 8v12 M4 4v16',
} as const

export function Ic({ ten }: { ten: keyof typeof ICON }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICON[ten]} />
    </svg>
  )
}

/** Bỏ dấu chấm cuối để ghép được vào câu. */
export const loiThanhChu = (e: unknown) => (e instanceof LoiApi ? e.message : 'Có lỗi xảy ra, vui lòng thử lại').replace(/\.$/, '')

/** Tải dữ liệu khi mở màn; giữ dữ liệu cũ khi tải lại để màn hình không nháy. */
export function useTai<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [loi, setLoi] = useState<string | null>(null)
  const ham = useRef(fn)
  ham.current = fn
  const taiLai = useCallback(async () => {
    try {
      setData(await ham.current())
      setLoi(null)
    } catch (e) {
      setLoi(loiThanhChu(e))
    }
  }, [])
  useEffect(() => {
    void taiLai()
  }, [taiLai])
  return { data, loi, taiLai }
}

export interface KetQua {
  ok: boolean
  chu: ReactNode
}

/** Kết quả một thao tác: nói rõ thành công hay lý do bị từ chối, không tự biến mất. */
export function BaoKetQua({ kq }: { kq: KetQua | null | undefined }) {
  if (!kq) return null
  return (
    <div className={`banner ${kq.ok ? 'banner-success' : 'banner-danger'}`} role={kq.ok ? 'status' : 'alert'}>
      <Ic ten={kq.ok ? 'tich' : 'canhBao'} />
      <div>{kq.chu}</div>
    </div>
  )
}

/** Trạng thái đang tải / lỗi tải / rỗng dùng chung cho các danh sách. */
export function TrangThaiTai({ loi, taiLai }: { loi: string | null; taiLai: () => void }) {
  if (!loi) return <p className="muted trong">Đang tải…</p>
  return (
    <div className="banner banner-danger" role="alert">
      <Ic ten="canhBao" />
      <div className="grow">{loi}</div>
      <button className="btn btn-sm btn-secondary" onClick={taiLai}>
        Tải lại
      </button>
    </div>
  )
}

/** Hộp thoại dùng thẻ <dialog>: trình duyệt tự giữ tiêu điểm và đóng bằng Esc. */
export function HopThoai({ tieuDe, onDong, children }: { tieuDe: string; onDong: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className="hop-thoai" aria-labelledby="hop-thoai-ten" onCancel={(e) => (e.preventDefault(), onDong())}>
      <div className="row between">
        <h2 id="hop-thoai-ten">{tieuDe}</h2>
        <button className="icon-btn" aria-label="Đóng" onClick={onDong}>
          <Ic ten="x" />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Nhan({ loai, children }: { loai: 'success' | 'warning' | 'danger' | 'info' | 'neutral'; children: ReactNode }) {
  return <span className={`badge b-${loai}`}>{children}</span>
}

const MUI_GIO = 'Asia/Ho_Chi_Minh'
export const tien = (n: number | string) => `${Number(n).toLocaleString('vi-VN')}đ`
/** Ngày thuần yyyy-mm-dd (hạn trả) → dd/mm/yyyy, không qua Date để khỏi lệch múi giờ. */
export const ngay = (s: string) => s.slice(0, 10).split('-').reverse().join('/')
/** Thời điểm ISO → ngày / ngày giờ theo giờ Việt Nam. */
export const ngayCua = (s: string) =>
  new Date(s).toLocaleDateString('vi-VN', { timeZone: MUI_GIO, day: '2-digit', month: '2-digit', year: 'numeric' })
export const ngayGio = (s: string) =>
  new Date(s).toLocaleString('vi-VN', { timeZone: MUI_GIO, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
/** Số ngày từ hôm nay (giờ Việt Nam) tới hạn; âm là đã quá hạn. */
export const conMayNgay = (han: string) => {
  const homNay = new Date().toLocaleDateString('sv-SE', { timeZone: MUI_GIO })
  return Math.round((Date.parse(han.slice(0, 10)) - Date.parse(homNay)) / 86_400_000)
}
