import { type ReactNode, useEffect, useState } from 'react'
import { BanDoc } from './01-thu-vien/screens/BanDoc'
import { BaoCao } from './01-thu-vien/screens/BaoCao'
import { ChinhSachMuon } from './01-thu-vien/screens/ChinhSachMuon'
import { CoSoMang } from './01-thu-vien/screens/CoSoMang'
import { DanhMucSach } from './01-thu-vien/screens/DanhMucSach'
import { QuayMuonTra } from './01-thu-vien/screens/QuayMuonTra'
import { CheDoSuCo } from './02-in-an/screens/CheDoSuCo'
import { LenhIn } from './02-in-an/screens/LenhIn'
import { DanhSachHoanTien } from './03-vi-tai-khoan/screens/HoanTien'
import { NhanSu, VAI_TRO } from './03-vi-tai-khoan/screens/NhanSu'
import { YeuCauDuLieu } from './03-vi-tai-khoan/screens/YeuCauDuLieu'
import { DangNhap } from './chung/DangNhap'
import { HET_PHIEN, luuPhien, phienHienTai, type Phien } from './chung/api'

type VaiTro = 'LIBRARIAN' | 'ADMIN' | 'ACCOUNTANT' | 'SUPPORT_L2'

interface Muc {
  id: string
  ten: string
  nhom: string
  vaiTro: VaiTro[]
  ve: (p: Phien) => ReactNode
}

const laQt = (p: Phien) => p.role === 'ADMIN'

/** Menu theo vai trò, khớp quyền ở BE 1 (quản trị luôn được phép). */
const MENU: Muc[] = [
  { id: 'quay', ten: 'Quầy mượn/trả', nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <QuayMuonTra laQuanTri={laQt(p)} /> },
  { id: 'sach', ten: 'Danh mục sách', nhom: 'Thư viện', vaiTro: ['LIBRARIAN', 'SUPPORT_L2'], ve: (p) => <DanhMucSach laQuanTri={laQt(p)} /> },
  { id: 'ban-doc', ten: 'Bạn đọc', nhom: 'Thư viện', vaiTro: ['LIBRARIAN', 'SUPPORT_L2'], ve: () => <BanDoc /> },
  { id: 'chinh-sach', ten: 'Chính sách mượn', nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <ChinhSachMuon laQuanTri={laQt(p)} /> },
  { id: 'bao-cao', ten: 'Báo cáo', nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <BaoCao laQuanTri={laQt(p)} /> },
  {
    id: 'lenh-in',
    ten: 'Lệnh in',
    nhom: 'In ấn',
    vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'],
    ve: (p) => <LenhIn laQuanTri={laQt(p)} duocHoan />,
  },
  { id: 'hoan-tien', ten: 'Hoàn tiền in lỗi', nhom: 'In ấn', vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'], ve: () => <DanhSachHoanTien /> },
  { id: 'su-co', ten: 'Sự cố', nhom: 'In ấn', vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'], ve: (p) => <CheDoSuCo laQuanTri={laQt(p)} /> },
  { id: 'co-so', ten: 'Cơ sở & Wi-Fi', nhom: 'Quản trị', vaiTro: [], ve: () => <CoSoMang /> },
  { id: 'nhan-su', ten: 'Nhân sự', nhom: 'Quản trị', vaiTro: [], ve: (p) => <NhanSu toi={p.user.id} /> },
  { id: 'du-lieu', ten: 'Yêu cầu dữ liệu', nhom: 'Quản trị', vaiTro: [], ve: () => <YeuCauDuLieu /> },
]

const duocXem = (m: Muc, p: Phien) => p.role === 'ADMIN' || m.vaiTro.includes(p.role as VaiTro)

export function App() {
  const [phien, setPhien] = useState<Phien | null>(phienHienTai())
  const [trang, setTrang] = useState<string | null>(null)

  useEffect(() => {
    const het = () => {
      setPhien(null)
      setTrang(null)
    }
    window.addEventListener(HET_PHIEN, het)
    return () => window.removeEventListener(HET_PHIEN, het)
  }, [])

  if (!phien) return <DangNhap onXong={setPhien} />

  const menu = MENU.filter((m) => duocXem(m, phien))
  const hienTai = menu.find((m) => m.id === trang) ?? menu[0]
  const nhom = [...new Set(menu.map((m) => m.nhom))]

  return (
    <div className="khung">
      <header>
        <span className="logo">Smart-Lib</span>
        <span className="nguoi" data-testid="nguoi-dung">
          {phien.user.full_name} · {VAI_TRO[phien.role ?? ''] ?? phien.role}
        </span>
        <button
          className="phu"
          onClick={() => {
            luuPhien(null)
            setPhien(null)
            setTrang(null)
          }}
        >
          Đăng xuất
        </button>
      </header>
      <div className="than">
        <nav aria-label="Chức năng">
          {nhom.map((g) => (
            <div key={g}>
              <div className="nhom-menu">{g}</div>
              {menu
                .filter((m) => m.nhom === g)
                .map((m) => (
                  <button key={m.id} aria-current={m.id === hienTai?.id} onClick={() => setTrang(m.id)}>
                    {m.ten}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <main key={hienTai?.id}>{hienTai?.ve(phien)}</main>
      </div>
    </div>
  )
}
