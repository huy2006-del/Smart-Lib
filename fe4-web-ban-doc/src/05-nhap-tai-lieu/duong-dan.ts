import { useEffect, useState } from 'react'

/**
 * Đường dẫn của phần 05:
 *   #/nhap-tai-lieu               gộp ảnh thành PDF
 *   #/nhap-tai-lieu/<id tệp>      xem trước một tệp đã tải lên
 *   #/lenh-in                     lệnh in của tôi
 *   #/lenh-in/<id hoặc mã lệnh>   chi tiết lệnh in
 */
const GOC = ['nhap-tai-lieu', 'lenh-in']

export function useDuongDan() {
  const [h, setH] = useState(location.hash)
  useEffect(() => {
    const doi = () => setH(location.hash)
    window.addEventListener('hashchange', doi)
    return () => window.removeEventListener('hashchange', doi)
  }, [])
  const [goc, con] = h.replace(/^#\/?/, '').split('/')
  return { goc, con: con ? decodeURIComponent(con) : null }
}

/** App.tsx dùng để biết khi nào hiện <NhapTaiLieu />. */
export const useLaNhapTaiLieu = () => GOC.includes(useDuongDan().goc)
