import { NutDangNhap } from './NutLucian'
import { Mail, GraduationCap } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { goi, LoiApi, luuPhien, type Phien } from './api'
import './DangNhap.css'
import { NutGoogle } from './NutGoogle'

const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
// Ô email thử chỉ hiện khi đang phát triển, hoặc khi chưa cấu hình Google (giống FE3)
const CHO_EMAIL_THU = import.meta.env.DEV || !GOOGLE_CLIENT_ID

export interface DangNhapProps {
  onXong: (p: Phien) => void
  lyDo?: string | null
}

export function DangNhap({ onXong, lyDo }: DangNhapProps) {
  const [email, setEmail] = useState('')
  const [loi, setLoi] = useState<string | null>(lyDo ?? null)
  const [dangGui, setDangGui] = useState(false)
  const [thanhCong, setThanhCong] = useState(false)
  const [rung, setRung] = useState(false)

  async function dangNhap(duong: string, body: object) {
    setLoi(null)
    setDangGui(true)
    try {
      const p = await goi<Phien>(duong, { method: 'POST', body })
      if (p.role) {
        setLoi('Đây là tài khoản nhân sự. Vui lòng dùng web quản trị.')
        setRung(true)
        return
      }
      setThanhCong(true)
      setTimeout(() => {
        luuPhien(p)
        onXong(p)
      }, 550)
    } catch (err) {
      setLoi(err instanceof LoiApi ? err.message : 'Không kết nối được máy chủ. Hãy thử lại.')
      setRung(true)
    } finally {
      setDangGui(false)
    }
  }

  const gui = (e: FormEvent) => {
    e.preventDefault()
    if (dangGui || thanhCong) return
    const v = email.trim()
    if (!v) {
      setLoi('Vui lòng nhập email trường.')
      setRung(true)
      return
    }
    dangNhap('/auth/dev-login', { email: v.includes('@') ? v : `${v}@truong.edu.vn` })
  }

  return (
    <main className="sl-layout">
      <aside className="sl-hero">
        <div className="sl-copy">
          <h2>Thư viện của bạn,<br /><span>trong tầm tay.</span></h2>
          <p>Theo dõi hạn trả, gia hạn và đặt trước sách tại các cơ sở của trường.</p>
        </div>
      </aside>
      <section className="sl-form-side">
        <img className="uth-logo" src="/uth.png" alt="UTH" />
        <div
          className={`sl-form-box ${rung ? 'is-shake' : ''}`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setRung(false)
          }}
        >
          <form onSubmit={gui} noValidate>
            <div className="sl-role"><GraduationCap size={21} aria-hidden="true" /> Cổng bạn đọc</div>
              <h1>Đăng nhập</h1>
              <p className="sl-mfa-sub">Sử dụng tài khoản trường để vào thư viện.</p>

            {GOOGLE_CLIENT_ID && (
              <NutGoogle clientId={GOOGLE_CLIENT_ID} onToken={(id_token) => dangNhap('/auth/google', { id_token })} />
            )}
            {!CHO_EMAIL_THU && loi && <p role="alert" className="sl-err-text">{loi}</p>}

            {GOOGLE_CLIENT_ID && CHO_EMAIL_THU && <div className="sl-or">hoặc dùng email thử</div>}
            {CHO_EMAIL_THU && (
              <>
                <div className={`sl-field ${loi ? 'is-bad' : ''}`}>
                  <label htmlFor="email">Email sinh viên</label>
                  <div className="sl-input-wrap">
                  <Mail size={20} aria-hidden="true" />
                    <input
                      id="email" aria-invalid={!!loi} aria-describedby="email-error"
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                        setLoi(null)
                      }}
                      placeholder="ten@truong.edu.vn"
                      autoComplete="username"
                      required
                    />
                  </div>
                  <div className="sl-err-wrap">
                    <span id="email-error" role="alert" className="sl-err-text">{loi}</span>
                  </div>
                </div>

                <NutDangNhap nhan="Đăng nhập" dangGui={dangGui} thanhCong={thanhCong} />
              </>
            )}
          </form>
        </div>
      </section>
    </main>
  )
}
