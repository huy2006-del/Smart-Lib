import { useState } from 'react'
import { TraCuuSach } from './01-thu-vien/screens/TraCuuSach'
import { CheDoSuCo } from './02-in-an/screens/CheDoSuCo'
import { DangNhap } from './chung/DangNhap'
import { luuPhien, phienHienTai, type Phien } from './chung/api'

const VAI_TRO: Record<string, string> = {
  LIBRARIAN: 'Thủ thư',
  ADMIN: 'Quản trị viên',
  ACCOUNTANT: 'Kế toán',
  SUPPORT_L2: 'Hỗ trợ kỹ thuật',
}

type Trang = 'sach' | 'su-co'

export function App() {
  const [phien, setPhien] = useState<Phien | null>(phienHienTai())
  const [trang, setTrang] = useState<Trang>('sach')

  if (!phien) return <DangNhap onXong={setPhien} />

  return (
    <div className="khung">
      <header>
        <span className="logo">Smart-Lib</span>
        <nav>
          <button aria-current={trang === 'sach'} onClick={() => setTrang('sach')}>
            Thư viện
          </button>
          <button aria-current={trang === 'su-co'} onClick={() => setTrang('su-co')}>
            In ấn · Sự cố
          </button>
        </nav>
        <span className="nguoi" data-testid="nguoi-dung">
          {phien.user.full_name} · {VAI_TRO[phien.role ?? ''] ?? phien.role}
        </span>
        <button
          className="phu"
          onClick={() => {
            luuPhien(null)
            setPhien(null)
          }}
        >
          Đăng xuất
        </button>
      </header>
      <main>{trang === 'sach' ? <TraCuuSach /> : <CheDoSuCo laQuanTri={phien.role === 'ADMIN'} />}</main>
    </div>
  )
}
