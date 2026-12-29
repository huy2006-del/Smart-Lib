import { useDuongDan } from './duong-dan'
import { ChiTietLenh } from './screens/ChiTietLenh'
import { DanhSachLenh } from './screens/DanhSachLenh'
import { GopAnh } from './screens/GopAnh'
import { XemTruocTep } from './screens/XemTruocTep'
import './nhap-tai-lieu.css'

/**
 * Phần 05: nhập tài liệu từ ảnh, xem trước tệp, chi tiết lệnh in (UC-11, UC-16).
 * `duongIn` nối sang luồng in của phần 03: nhận id tệp, trả đường dẫn. Bỏ trống thì không hiện nút "Tiếp tục in".
 */
export function NhapTaiLieu({ duongIn }: { duongIn?: (idTep: string) => string }) {
  const { goc, con } = useDuongDan()
  const laLenh = goc === 'lenh-in'
  return (
    <main className="wrap ntl">
      <nav className="ntl-muc" aria-label="Mục in ấn">
        <a href="#/nhap-tai-lieu" aria-current={laLenh ? undefined : 'page'}>
          Gộp ảnh để in
        </a>
        <a href="#/lenh-in" aria-current={laLenh ? 'page' : undefined}>
          Lệnh in của tôi
        </a>
      </nav>
      {laLenh ? (
        con ? <ChiTietLenh key={con} id={con} /> : <DanhSachLenh />
      ) : con ? (
        <XemTruocTep key={con} id={con} duongIn={duongIn} />
      ) : (
        <GopAnh />
      )}
    </main>
  )
}
