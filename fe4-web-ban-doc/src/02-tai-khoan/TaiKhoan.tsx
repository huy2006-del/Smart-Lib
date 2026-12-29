import { useEffect, useState } from 'react'
import { Ic, TrangThaiTai, useTai } from '../chung/dung-chung'
import { DangMuon } from './screens/DangMuon'
import { DatTruocCuaToi } from './screens/DatTruocCuaToi'
import { DatTruocSach } from './screens/DatTruocSach'
import { DongYDuLieu } from './screens/DongYDuLieu'
import { PhiPhat } from './screens/PhiPhat'
import { LenhIn } from './screens/LenhIn'
import { layHoSo } from './services/tai-khoan'
import './tai-khoan.css'

const MUC = [
  { id: 'dang-muon', ten: 'Đang mượn', icon: 'book' },
  { id: 'dat-truoc', ten: 'Đặt trước', icon: 'lich' },
  { id: 'phi-phat', ten: 'Phí phạt', icon: 'vi' },
  { id: 'in-an', ten: 'Lệnh in', icon: 'mayIn' },
  { id: 'du-lieu', ten: 'Dữ liệu cá nhân', icon: 'khien' },
] as const

const LY_DO_CHAN: Record<string, string> = {
  ACCOUNT_LOCKED: 'Tài khoản đang bị khóa. Liên hệ thủ thư để được hỗ trợ.',
  ACCOUNT_GRADUATED: 'Tài khoản đã tốt nghiệp nên không mượn mới được.',
  HAS_OVERDUE: 'Bạn còn sách quá hạn, cần trả trước khi mượn mới.',
  HAS_UNPAID_FINES: 'Bạn còn phí phạt chưa trả, cần trả trước khi mượn mới.',
}

function useDuongDan() {
  const [h, setH] = useState(location.hash)
  useEffect(() => {
    const doi = () => setH(location.hash)
    window.addEventListener('hashchange', doi)
    return () => window.removeEventListener('hashchange', doi)
  }, [])
  return h.replace(/^#\/?/, '').split('/')
}

/**
 * Phần tài khoản bạn đọc. Đường dẫn:
 *   #/tai-khoan/dang-muon | dat-truoc | phi-phat | du-lieu
 *   #/dat-truoc/<id đầu sách>   trang chi tiết sách (Người 3) chỉ cần đặt liên kết tới đây
 */
export function TaiKhoan() {
  const [goc, con] = useDuongDan()
  const hoSo = useTai(layHoSo)
  const [deSau, setDeSau] = useState(false)

  if (!hoSo.data)
    return (
      <main className="wrap acc-mot">
        <TrangThaiTai loi={hoSo.loi} taiLai={hoSo.taiLai} />
      </main>
    )

  const h = hoSo.data
  const datSach = goc === 'dat-truoc' && con ? con : null
  const muc = datSach ? 'dat-truoc' : (MUC.find((m) => goc === 'tai-khoan' && m.id === con)?.id ?? 'dang-muon')

  // SF-02: chưa đồng ý phiên bản hiện hành thì hiện màn đồng ý trước; chọn "Để sau" vẫn xem được tài khoản
  if (h.consent_required && !deSau)
    return (
      <main className="wrap acc-mot">
        <DongYDuLieu hoSo={h} taiLaiHoSo={hoSo.taiLai} onDeSau={() => setDeSau(true)} />
      </main>
    )

  const chan = h.borrow_block_reasons.flatMap((r) => LY_DO_CHAN[r] ?? [])

  return (
    <main className="wrap acc">
      <aside>
        <div className="vcard">
          <span>Thẻ bạn đọc</span>
          <p className="ten">{h.user.full_name}</p>
          <p className="num">{h.user.student_code ?? h.user.email}</p>
        </div>
        <nav className="acc-nav" aria-label="Mục tài khoản">
          {MUC.map((m) => (
            <a key={m.id} href={`#/tai-khoan/${m.id}`} aria-current={m.id === muc ? 'page' : undefined}>
              <Ic ten={m.icon} />
              {m.ten}
            </a>
          ))}
        </nav>
      </aside>
      <div className="acc-than">
        {h.consent_required && muc !== 'du-lieu' && (
          <div className="banner banner-warning">
            <Ic ten="canhBao" />
            <div className="grow">
              <strong>Bạn chưa đồng ý xử lý dữ liệu</strong>
              Chưa mượn, đặt trước và in mới được.
            </div>
            <button className="btn btn-sm btn-secondary" onClick={() => setDeSau(false)}>
              Xem và đồng ý
            </button>
          </div>
        )}
        {chan.map((c) => (
          <div key={c} className="banner banner-warning">
            <Ic ten="canhBao" />
            <div>{c}</div>
          </div>
        ))}
        {datSach ? (
          <DatTruocSach key={datSach} id={datSach} hoSo={h} />
        ) : muc === 'dat-truoc' ? (
          <DatTruocCuaToi />
        ) : muc === 'phi-phat' ? (
          <PhiPhat taiLaiHoSo={hoSo.taiLai} />
        ) : muc === 'in-an' ? (
          <LenhIn />
        ) : muc === 'du-lieu' ? (
          <DongYDuLieu hoSo={h} taiLaiHoSo={hoSo.taiLai} />
        ) : (
          <DangMuon />
        )}
      </div>
    </main>
  )
}
