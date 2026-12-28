import { Folio } from './folio/Folio'
import { LibraryBig } from 'lucide-react'
import { gonMuc } from './chung/NutLucian'
import { Menu, X, LogOut, ScanLine, BookCopy, Users, ScrollText, ChartColumn, Printer, Receipt, TriangleAlert, Wifi, Contact, Database, type LucideIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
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
  icon: LucideIcon
  id: string
  ten: string
  nhom: string
  vaiTro: VaiTro[]
  ve: (p: Phien) => ReactNode
}

const laQt = (p: Phien) => p.role === 'ADMIN'

/** Menu theo vai trò, khớp quyền ở BE 1 (quản trị luôn được phép). */
const MENU: Muc[] = [
  { id: 'quay', ten: 'Quầy mượn/trả', icon: ScanLine, nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <QuayMuonTra laQuanTri={laQt(p)} /> },
  { id: 'sach', ten: 'Danh mục sách', icon: BookCopy, nhom: 'Thư viện', vaiTro: ['LIBRARIAN', 'SUPPORT_L2'], ve: (p) => <DanhMucSach laQuanTri={laQt(p)} /> },
  { id: 'ban-doc', ten: 'Bạn đọc', icon: Users, nhom: 'Thư viện', vaiTro: ['LIBRARIAN', 'SUPPORT_L2'], ve: () => <BanDoc /> },
  { id: 'chinh-sach', ten: 'Chính sách mượn', icon: ScrollText, nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <ChinhSachMuon laQuanTri={laQt(p)} /> },
  { id: 'bao-cao', ten: 'Báo cáo', icon: ChartColumn, nhom: 'Thư viện', vaiTro: ['LIBRARIAN'], ve: (p) => <BaoCao laQuanTri={laQt(p)} /> },
  {
    id: 'lenh-in',
    ten: 'Lệnh in', icon: Printer, nhom: 'In ấn',
    vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'],
    ve: (p) => <LenhIn laQuanTri={laQt(p)} duocHoan />,
  },
  { id: 'hoan-tien', ten: 'Hoàn tiền in lỗi', icon: Receipt, nhom: 'In ấn', vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'], ve: () => <DanhSachHoanTien /> },
  { id: 'su-co', ten: 'Sự cố', icon: TriangleAlert, nhom: 'In ấn', vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'], ve: (p) => <CheDoSuCo laQuanTri={laQt(p)} /> },
  { id: 'co-so', ten: 'Cơ sở & Wi-Fi', icon: Wifi, nhom: 'Quản trị', vaiTro: [], ve: () => <CoSoMang /> },
  { id: 'nhan-su', ten: 'Nhân sự', icon: Contact, nhom: 'Quản trị', vaiTro: [], ve: (p) => <NhanSu toi={p.user.id} /> },
  { id: 'du-lieu', ten: 'Yêu cầu dữ liệu', icon: Database, nhom: 'Quản trị', vaiTro: [], ve: () => <YeuCauDuLieu /> },
]

const duocXem = (m: Muc, p: Phien) => p.role === 'ADMIN' || m.vaiTro.includes(p.role as VaiTro)

export function App() {
  const [explore, setExplore] = useState(false)
  const [phien, setPhien] = useState<Phien | null>(phienHienTai())
  const noiDung = useRef<HTMLElement>(null)
  const [moMenu, setMoMenu] = useState(false)
  const [trang, setTrang] = useState<string | null>(null)

  useEffect(() => {
    const het = () => {
      setExplore(false)
      setPhien(null)
      setMoMenu(false)
      setTrang(null)
    }
    window.addEventListener(HET_PHIEN, het)
    return () => window.removeEventListener(HET_PHIEN, het)
  }, [])

  if (!phien) return <Folio><DangNhap onXong={setPhien} /></Folio>

  const menu = MENU.filter((m) => duocXem(m, phien))
  const hienTai = menu.find((m) => m.id === trang) ?? menu[0]
  const nhom = [...new Set(menu.map((m) => m.nhom))]

  return (
    <>
      {explore && <div className="fo-overlay"><Folio onBack={() => setExplore(false)} /></div>}
      <div inert={explore} className="khung u006" onClickCapture={gonMuc}>
        <button className="bo-qua" onClick={() => noiDung.current?.focus()}>Đến nội dung chính</button>
        <header>
          <button className="menu-mobile phu" aria-label="Menu" aria-expanded={moMenu} aria-controls="menu"
            onClick={() => setMoMenu(!moMenu)}>
            {moMenu ? <X /> : <Menu />}
          </button>
          <span className="logo"><img className="uth-logo" src="/uth.png" alt="UTH" /><span>Smart-Lib</span></span>
          <span className="portal">Quản trị</span>
            <button className="fo-launch" aria-label="Khám phá sách" onClick={() => setExplore(true)}><LibraryBig size={18}/><span>Khám phá</span></button>
          <span className="nguoi" data-testid="nguoi-dung">
            <strong>{phien.user.full_name}</strong>
            {VAI_TRO[phien.role ?? ''] ?? phien.role}
          </span>
          <button
            className="phu"
            onClick={() => {
              luuPhien(null)
              setExplore(false)
              setPhien(null)
              setMoMenu(false)
              setTrang(null)
            }}
          >
            <LogOut size={18} aria-hidden="true" /> Đăng xuất
          </button>
        </header>
        <div className="than">
          <nav id="menu" className={moMenu ? "mo" : ""} aria-label="Chức năng">
            {nhom.map((g) => (
              <div key={g}>
                <div className="nhom-menu">{g}</div>
                {menu
                  .filter((m) => m.nhom === g)
                  .map((m) => (
                    <button key={m.id} aria-current={m.id === hienTai?.id} onClick={() => {
                      setTrang(m.id)
                      setMoMenu(false)
                      if (moMenu) requestAnimationFrame(() => noiDung.current?.focus())
                    }}>
                      <m.icon size={19} aria-hidden="true" />
                      {m.ten}
                    </button>
                  ))}
              </div>
            ))}
          </nav>
          <main key={hienTai?.id} ref={noiDung} tabIndex={-1}>
            <div className="nhom-trang">{hienTai?.nhom}</div>
            {hienTai?.ve(phien)}
          </main>
        </div>
      </div>
    </>
  )
}
