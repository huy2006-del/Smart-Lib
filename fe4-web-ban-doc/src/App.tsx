import { Folio } from './folio/Folio'
import { LibraryBig } from 'lucide-react'
import { gonMuc } from './chung/NutLucian'
import { useEffect, useState } from 'react'
import { TaiKhoan } from './02-tai-khoan/TaiKhoan'
import { HET_PHIEN, luuPhien, phienHienTai, type Phien } from './chung/api'
import { DangNhap } from './chung/DangNhap'
import { LogOut } from 'lucide-react'

/**
 * Khung tối thiểu để chạy phần 02 (Người 4). Khi khung và trang tra cứu của Người 3 lên main:
 * giữ khung đó, gắn <TaiKhoan /> cho các đường dẫn #/tai-khoan/... và #/dat-truoc/... như dưới đây.
 */
export function App() {
  const [explore, setExplore] = useState(false)
  const [phien, setPhien] = useState<Phien | null>(phienHienTai())
  const [lyDo, setLyDo] = useState<string | null>(null)

  useEffect(() => {
    const het = () => {
      setLyDo('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.')
      setExplore(false)
      setPhien(null)
    }
    window.addEventListener(HET_PHIEN, het)
    return () => window.removeEventListener(HET_PHIEN, het)
  }, [])

  if (!phien) return <Folio autoLogin={!!lyDo}><DangNhap key={lyDo} lyDo={lyDo} onXong={setPhien} /></Folio>

  return (
    <>
      {explore && <div className="fo-overlay"><Folio onBack={() => setExplore(false)} /></div>}
      <div inert={explore} className="u006" onClickCapture={gonMuc}>
        <header className="hdr">
          <div className="wrap">
            <a className="logo" href="#/tai-khoan/dang-muon">
              <img className="uth-logo" src="/uth.png" alt="UTH" /><span>Smart-Lib</span>
            </a>
            <span className="portal">Cổng bạn đọc</span>
            <button className="fo-launch" aria-label="Khám phá sách" onClick={() => setExplore(true)}><LibraryBig size={18}/><span>Khám phá</span></button>
            <div className="right">
              <span className="sm ten" data-testid="nguoi-dung">
                {phien.user.full_name}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  luuPhien(null)
                  setLyDo(null)
                  setExplore(false)
                  setPhien(null)
                }}
              >
                <LogOut size={18} aria-hidden="true" /> Đăng xuất
              </button>
            </div>
          </div>
        </header>
        <TaiKhoan key={phien.user.id} />
      </div>
    </>
  )
}
