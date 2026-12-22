import { useState } from 'react'
import { goi, luuPhien, type Phien } from './api'
import { BaoKetQua, loiThanhChu } from './dung-chung'

/** Đăng nhập bạn đọc. Bản chạy thật dùng Google; khi dev BE 1 bật AUTH_DEV_LOGIN để nhập email thử. */
export function DangNhap({ lyDo, onXong }: { lyDo: string | null; onXong: (p: Phien) => void }) {
  const [email, setEmail] = useState(import.meta.env.DEV ? 'anh.nm22@truong.edu.vn' : '')
  const [loi, setLoi] = useState<string | null>(lyDo)
  const [dangGui, setDangGui] = useState(false)

  async function dangNhap() {
    setLoi(null)
    setDangGui(true)
    try {
      const p = await goi<Phien>('/auth/dev-login', { method: 'POST', body: { email } })
      if (p.role) {
        setLoi('Đây là tài khoản nhân sự. Vui lòng dùng web quản trị.')
        return
      }
      luuPhien(p)
      onXong(p)
    } catch (e) {
      setLoi(loiThanhChu(e))
    } finally {
      setDangGui(false)
    }
  }

  return (
    <main className="wrap dang-nhap">
      <form className="card" onSubmit={(e) => (e.preventDefault(), void dangNhap())}>
        <h1>Đăng nhập</h1>
        <p className="muted">Dùng email trường để đặt trước, gia hạn và trả phí phạt.</p>
        <div className="field">
          <label htmlFor="email">Email trường</label>
          <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <button className="btn btn-primary btn-block" disabled={dangGui}>
          {dangGui ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
        <BaoKetQua kq={loi ? { ok: false, chu: loi } : null} />
      </form>
    </main>
  )
}
