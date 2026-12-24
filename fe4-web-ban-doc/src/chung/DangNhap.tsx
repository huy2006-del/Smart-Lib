import { useState, type CSSProperties, type FormEvent } from 'react'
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

// Cùng chiều cao và màu với kệ sách của FE3
const SACH: [number, string][] = [
  [92, '#294977'], [126, '#a85a16'], [72, '#3d6ea3'], [106, '#692a14'], [128, '#466a98'], [86, '#2d6a42'],
  [114, '#b3571a'], [64, '#d8dce3'], [118, '#325a8c'], [96, '#7a4d22'], [78, '#356091'],
]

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
        <div className="sl-hero-glow" aria-hidden="true" />
        <div className="sl-brand">
          <span className="sl-brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M5 19V5" />
              <path d="M9 19V5" />
              <path d="M13 19V5" />
              <path d="M17 19l2-13" />
            </svg>
          </span>
          <span className="sl-brand-name">Smart-Lib</span>
        </div>
        <div className="sl-hero-copy">
          <h2>
            Thư viện của bạn,
            <br />
            Một lần đăng nhập.
          </h2>
          <p>Tra sách ở 5 cơ sở, gia hạn, đặt trước và in tài liệu bằng tài khoản sinh viên.</p>
        </div>

        <div className="sl-bookshelf" aria-hidden="true">
          {SACH.map(([h, c], i) => (
            <span key={i} className="bk" style={{ '--h': `${h}px`, '--c': c } as CSSProperties} />
          ))}
        </div>

        <div className="sl-stats">
          <div>
            <strong>120.000</strong>
            <span>đầu sách và tài liệu</span>
          </div>
          <div>
            <strong>5</strong>
            <span>cơ sở</span>
          </div>
          <div>
            <strong>3</strong>
            <span>tờ in miễn phí mỗi tháng</span>
          </div>
        </div>
      </aside>

      <section className="sl-form-side">
        <div
          className={`sl-form-box ${rung ? 'is-shake' : ''}`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setRung(false)
          }}
        >
          <form onSubmit={gui} noValidate>
            <h1>Đăng nhập sinh viên</h1>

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
                    <input
                      id="email"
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
                    <span role="alert" className="sl-err-text">{loi}</span>
                  </div>
                </div>

                <button type="submit" disabled={dangGui || thanhCong} className="sl-flip">
      <span className="front">
        {dangGui ? (<><i className="sl-spin" aria-hidden="true" />Đang xử lý…</>) : thanhCong ? 'Xin chào!' : 'Đăng nhập'}
      </span>
      <span className="back" aria-hidden="true">Vào thư viện →</span>
    </button>
              </>
            )}
          </form>
        </div>
      </section>
    </main>
  )
}
