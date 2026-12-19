import { useState } from 'react'
import { goi, LoiApi, luuPhien, type Phien } from './api'

/**
 * Đăng nhập nhân sự. Bản chạy thật dùng Google (email UTH); khi dev bật AUTH_DEV_LOGIN để nhập email thử.
 * Nhân sự bắt buộc 2FA: lần đầu hiện bí mật TOTP để thêm vào Google/Microsoft Authenticator.
 */
export function DangNhap({ onXong }: { onXong: (p: Phien) => void }) {
  const [email, setEmail] = useState('thuthu.cs1@truong.edu.vn')
  const [tam, setTam] = useState<Phien | null>(null)
  const [biMat, setBiMat] = useState<string | null>(null)
  const [ma, setMa] = useState('')
  const [loi, setLoi] = useState<string | null>(null)
  const [dangGui, setDangGui] = useState(false)

  async function chay(fn: () => Promise<void>) {
    setLoi(null)
    setDangGui(true)
    try {
      await fn()
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
    } finally {
      setDangGui(false)
    }
  }

  const dangNhap = () =>
    chay(async () => {
      const p = await goi<Phien>('/auth/dev-login', { method: 'POST', body: { email } })
      if (!p.role) throw new LoiApi(403, 'FORBIDDEN', 'Tài khoản này không phải nhân sự thư viện')
      if (!p.mfa_required) return onXong(luuVa(p))
      setTam(p)
      if (!p.mfa_enrolled) {
        const s = await goi<{ secret: string }>('/auth/mfa/setup', { method: 'POST', token: p.access_token })
        setBiMat(s.secret)
      }
    })

  const xacMinh = () =>
    chay(async () => {
      const p = await goi<Phien>('/auth/mfa/verify', { method: 'POST', body: { code: ma }, token: tam!.access_token })
      onXong(luuVa(p))
    })

  return (
    <main className="khung-dang-nhap">
      <section className="the">
        <h1>Smart-Lib</h1>
        <p className="phu">Web quản trị thư viện · thủ thư, quản trị viên, kế toán</p>
        {!tam ? (
          <form onSubmit={(e) => (e.preventDefault(), dangNhap())}>
            <label htmlFor="email">Email nhân sự</label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <button type="submit" disabled={dangGui}>
              Đăng nhập
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => (e.preventDefault(), xacMinh())}>
            {biMat && (
              <div className="bi-mat">
                Thêm khóa này vào ứng dụng xác thực (Google/Microsoft Authenticator):
                <code data-testid="bi-mat-totp">{biMat}</code>
              </div>
            )}
            <label htmlFor="ma">Mã xác thực 6 số</label>
            <input id="ma" inputMode="numeric" pattern="\d{6}" value={ma} onChange={(e) => setMa(e.target.value)} required />
            <button type="submit" disabled={dangGui}>
              Xác nhận
            </button>
          </form>
        )}
        {loi && (
          <p role="alert" className="loi">
            {loi}
          </p>
        )}
      </section>
    </main>
  )
}

function luuVa(p: Phien) {
  luuPhien(p)
  return p
}
