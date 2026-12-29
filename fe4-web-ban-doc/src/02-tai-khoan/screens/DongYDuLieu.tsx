import { useState } from 'react'
import { goi } from '../../chung/api'
import { BaoKetQua, type KetQua, loiThanhChu, Nhan } from '../../chung/dung-chung'
import { NOI_DUNG_DONG_Y } from '../services/noi-dung-dong-y'
import { dongY, type HoSo } from '../services/tai-khoan'

/** UC-02, AD-02: hiện nội dung và phiên bản đang áp dụng, ghi nhận đồng ý. Từ chối thì vẫn xem được tài khoản. */
export function DongYDuLieu({ hoSo, taiLaiHoSo, onDeSau }: { hoSo: HoSo; taiLaiHoSo: () => Promise<void>; onDeSau?: () => void }) {
  const [kq, setKq] = useState<KetQua | null>(null)
  const [dangGui, setDangGui] = useState(false)
  const phienBan = hoSo.consent_version
  const noiDung = NOI_DUNG_DONG_Y[phienBan]

  async function taiDuLieu() {
    setDangGui(true)
    setKq(null)
    try {
      const data = await goi<object>('/me/data-export')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      link.download = 'smart-lib-du-lieu-ca-nhan.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (e) {
      setKq({ ok: false, chu: loiThanhChu(e) })
    } finally {
      setDangGui(false)
    }
  }

  async function dongYNgay() {
    setDangGui(true)
    setKq(null)
    try {
      await dongY(phienBan)
      setKq({ ok: true, chu: `Đã ghi nhận bạn đồng ý phiên bản ${phienBan}.` })
    } catch (e) {
      setKq({ ok: false, chu: `Chưa ghi nhận được: ${loiThanhChu(e)}` })
    }
    // Tải lại cả khi lỗi: phiên bản ở máy chủ có thể vừa đổi
    await taiLaiHoSo()
    setDangGui(false)
  }

  return (
    <section>
      <div className="row between tieu-de">
        <h1>Đồng ý xử lý dữ liệu</h1>
        {!hoSo.consent_required && <Nhan loai="success">Đã đồng ý</Nhan>}
      </div>
      <p className="muted">Phiên bản {phienBan}</p>
      {!onDeSau && <button className="btn btn-secondary" disabled={dangGui} onClick={taiDuLieu}>Tải dữ liệu cá nhân (JSON)</button>}

      {noiDung ? (
        <div className="card dong-y">
          {noiDung.map((n) => (
            <div key={n.muc}>
              <h2>{n.muc}</h2>
              <ul>
                {n.y.map((y) => (
                  <li key={y}>{y}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <BaoKetQua kq={{ ok: false, chu: 'Web chưa có nội dung của phiên bản này nên chưa thể đồng ý tại đây. Vui lòng báo thư viện.' }} />
      )}

      {hoSo.consent_required && (
        <>
          <p className="ghi-chu">Nếu chưa đồng ý, bạn vẫn xem tài khoản, trả sách và trả phí phạt được, nhưng không mượn và in mới.</p>
          <div className="nut-hang">
            <button className="btn btn-primary" disabled={dangGui || !noiDung} onClick={() => void dongYNgay()}>
              {dangGui ? 'Đang ghi nhận…' : 'Tôi đồng ý'}
            </button>
            {onDeSau && (
              <button className="btn btn-secondary" onClick={onDeSau}>
                Để sau
              </button>
            )}
          </div>
        </>
      )}
      <BaoKetQua kq={kq} />
    </section>
  )
}
