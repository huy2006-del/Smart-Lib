import { useEffect, useState } from 'react'
import { TaiKhoan } from './02-tai-khoan/TaiKhoan'
import { HET_PHIEN, luuPhien, phienHienTai, type Phien } from './chung/api'
import { DangNhap } from './chung/DangNhap'
import { Ic } from './chung/dung-chung'

/**
 * Khung tối thiểu để chạy phần 02 (Người 4). Khi khung và trang tra cứu của Người 3 lên main:
 * giữ khung đó, gắn <TaiKhoan /> cho các đường dẫn #/tai-khoan/... và #/dat-truoc/... như dưới đây.
 */
export function App() {
  const [phien, setPhien] = useState<Phien | null>(phienHienTai())
  const [lyDo, setLyDo] = useState<string | null>(null)

  useEffect(() => {
    const het = () => {
      setLyDo('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.')
      setPhien(null)
    }
    window.addEventListener(HET_PHIEN, het)
    return () => window.removeEventListener(HET_PHIEN, het)
  }, [])

  return (
    <>
      <header className="hdr">
        <div className="wrap">
          <a className="logo" href="#/tai-khoan/dang-muon">
            <span className="li">
              <Ic ten="thuVien" />
            </span>
            Smart-Lib
          </a>
          {phien && (
            <div className="right">
              <span className="sm ten" data-testid="nguoi-dung">
                {phien.user.full_name}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  luuPhien(null)
                  setLyDo(null)
                  setPhien(null)
                }}
              >
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </header>
      {phien ? <TaiKhoan key={phien.user.id} /> : <DangNhap key={lyDo} lyDo={lyDo} onXong={setPhien} />}
    </>
  )
}
