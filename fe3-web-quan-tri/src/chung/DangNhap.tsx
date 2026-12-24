import { useEffect, useRef, useState } from 'react'
import { goi, LoiApi, luuPhien, type Phien } from './api'
import './DangNhap.css'
import { NutGoogle } from './NutGoogle'

const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
// Ô email thử chỉ hiện khi đang phát triển, hoặc khi chưa cấu hình Google
const CHO_EMAIL_THU = import.meta.env.DEV || !GOOGLE_CLIENT_ID
/**
 * Đăng nhập nhân sự. Bản chạy thật dùng Google (email UTH); khi dev bật AUTH_DEV_LOGIN để nhập email thử.
 * Nhân sự bắt buộc 2FA: lần đầu hiện bí mật TOTP để thêm vào Google/Microsoft Authenticator.
 */
export function DangNhap({ onXong }: { onXong: (p: Phien) => void }) {
  const [email, setEmail] = useState('')
  const [tam, setTam] = useState<Phien | null>(null)
  const [biMat, setBiMat] = useState<string | null>(null)
  const [maArr, setMaArr] = useState<string[]>(['', '', '', '', '', ''])
  const [activeOtp, setActiveOtp] = useState<number>(-1)
  const [loi, setLoi] = useState<string | null>(null)
  const [dangGui, setDangGui] = useState(false)
  const [thanhCong, setThanhCong] = useState(false)
  const [rung, setRung] = useState(false)

  const otpRefs = useRef<(HTMLInputElement | null)[]>([])
  const ma = maArr.join('')

  useEffect(() => {
    if (tam && !thanhCong) {
      const timer = setTimeout(() => otpRefs.current[0]?.focus(), 250)
      return () => clearTimeout(timer)
    }
  }, [tam, thanhCong])

  const kichHoatRung = () => {
    setRung(false)
    requestAnimationFrame(() => setRung(true))
  }

  async function chay(fn: () => Promise<void>) {
    setLoi(null)
    setDangGui(true)
    try {
      await fn()
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
      kichHoatRung()
    } finally {
      setDangGui(false)
    }
  }

  // Dùng chung cho Google và email thử: kiểm tra vai trò rồi chuyển sang 2FA
  const sauDangNhap = async (p: Phien) => {
    if (!p.role) throw new LoiApi(403, 'FORBIDDEN', 'Tài khoản này không phải nhân sự thư viện')
    if (!p.mfa_required) {
      setThanhCong(true)
      setTimeout(() => onXong(luuVa(p)), 550)
      return
    }
    setEmail(p.user.email)
    setTam(p)
    if (!p.mfa_enrolled) {
      const s = await goi<{ secret: string }>('/auth/mfa/setup', { method: 'POST', token: p.access_token })
      setBiMat(s.secret)
    }
  }

  const dangNhap = () =>
    chay(async () => sauDangNhap(await goi<Phien>('/auth/dev-login', { method: 'POST', body: { email } })))

  const dangNhapGoogle = (idToken: string) =>
    chay(async () => sauDangNhap(await goi<Phien>('/auth/google', { method: 'POST', body: { id_token: idToken } })))

  const xacMinh = (codeToVerify = ma) =>
    chay(async () => {
      if (codeToVerify.length !== 6) {
        throw new LoiApi(400, 'BAD_CODE', 'Vui lòng nhập đủ 6 chữ số xác thực')
      }
      const p = await goi<Phien>('/auth/mfa/verify', {
        method: 'POST',
        body: { code: codeToVerify },
        token: tam!.access_token,
      })
      setThanhCong(true)
      setTimeout(() => onXong(luuVa(p)), 800)
    })

  const fillOtp = (startIdx: number, raw: string) => {
    const digits = raw.replace(/\D/g, '').split('')
    if (!digits.length) return
    const start = digits.length >= 6 ? 0 : startIdx
    const next = [...maArr]
    digits.forEach((d, offset) => {
      if (start + offset < 6) next[start + offset] = d
    })
    setMaArr(next)
    setLoi(null)

    const firstEmpty = next.indexOf('')
    if (firstEmpty === -1) {
      setActiveOtp(-1)
      otpRefs.current[5]?.blur()
      xacMinh(next.join(''))
    } else {
      const target = Math.max(firstEmpty, Math.min(5, start + digits.length))
      otpRefs.current[target]?.focus()
    }
  }

  const handleOtpKeyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (dangGui || thanhCong) return
    if (e.key === 'Backspace') {
      e.preventDefault()
      const next = [...maArr]
      if (next[i]) {
        next[i] = ''
        setMaArr(next)
      } else if (i > 0) {
        next[i - 1] = ''
        setMaArr(next)
        otpRefs.current[i - 1]?.focus()
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault()
      otpRefs.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i < 5) {
      e.preventDefault()
      otpRefs.current[i + 1]?.focus()
    }
  }

  const quayLaiDangNhap = () => {
    setTam(null)
    setBiMat(null)
    setMaArr(['', '', '', '', '', ''])
    setLoi(null)
    setThanhCong(false)
  }

  return (
    <main className="sl-layout">
      {/* CỘT TRÁI: THƯƠNG HIỆU & THỐNG KÊ */}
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
            Quản lý thông minh,
            <br />
            Vận hành hiệu quả.
          </h2>
          <p>
            Nền tảng quản lý thư viện tập trung – Theo dõi tài liệu, quản lý bạn đọc, kiểm soát hoạt động mượn trả và thống kê dữ liệu dễ dàng.
          </p>
        </div>

        {/* Minh họa kệ sách */}
        <div className="sl-bookshelf" aria-hidden="true">
          <span className="bk" style={{ '--h': '92px', '--c': '#294977' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '126px', '--c': '#a85a16' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '72px', '--c': '#3d6ea3' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '106px', '--c': '#692a14' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '128px', '--c': '#466a98' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '86px', '--c': '#2d6a42' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '114px', '--c': '#b3571a' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '64px', '--c': '#d8dce3' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '118px', '--c': '#325a8c' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '96px', '--c': '#7a4d22' } as React.CSSProperties} />
          <span className="bk" style={{ '--h': '78px', '--c': '#356091' } as React.CSSProperties} />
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
            <strong>24/7</strong>
            <span>hỗ trợ người dùng</span>
          </div>
        </div>
      </aside>

      {/* CỘT PHẢI: FORM ĐĂNG NHẬP / 2FA */}
      <section className="sl-form-side">
        <div
          className={`sl-form-box ${rung ? 'is-shake' : ''}`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setRung(false)
          }}
        >
          {!tam ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!dangGui && !thanhCong) dangNhap()
              }}
              noValidate
            >
              <h1>Đăng nhập web quản trị</h1>

              {GOOGLE_CLIENT_ID && <NutGoogle clientId={GOOGLE_CLIENT_ID} onToken={dangNhapGoogle} />}
              {!CHO_EMAIL_THU && loi && <p role="alert" className="sl-err-text">{loi}</p>}

              {GOOGLE_CLIENT_ID && CHO_EMAIL_THU && <div className="sl-or">hoặc dùng email thử</div>}
              {CHO_EMAIL_THU && (
                <>

              <div className={`sl-field ${loi ? 'is-bad' : ''}`}>
                <label htmlFor="email">Email nhân sự</label>
                <div className="sl-input-wrap">
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (loi) setLoi(null)
                    }}
                    placeholder="ten@truong.edu.vn"
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="sl-err-wrap">
                  <span role="alert" className="sl-err-text">
                    {loi}
                  </span>
                </div>
              </div>

              <button type="submit" disabled={dangGui || thanhCong} className="sl-flip">
      <span className="front">
        {dangGui ? (<><i className="sl-spin" aria-hidden="true" />Đang xử lý…</>) : thanhCong ? 'Xin chào!' : 'Đăng nhập'}
      </span>
      <span className="back" aria-hidden="true">Vào trang quản trị →</span>
    </button>
                </>
              )}
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!dangGui && !thanhCong) xacMinh()
              }}
              noValidate
            >
              <h1>Xác thực 2 bước</h1>
              <p className="sl-mfa-sub">Nhập mã 6 số từ ứng dụng xác thực cho {email}</p>

              {biMat && (
                <div className="sl-secret">
                  <span>Thêm khóa này vào ứng dụng xác thực (Google/Microsoft Authenticator):</span>
                  <code data-testid="bi-mat-totp">{biMat}</code>
                </div>
              )}

              <div className="sl-otp-wrap">
                <label htmlFor="ma-0" className="sl-otp-label">
                  Mã xác thực 6 số
                </label>
                <div
                  className={`sl-otp-row ${loi ? 'is-err' : ''} ${dangGui ? 'is-busy' : ''} ${thanhCong ? 'is-merge' : ''}`}
                  role="group"
                  aria-label="Các ô nhập mã"
                >
                  {maArr.map((digit, i) => (
                    <div
                      key={i}
                      className={`sl-otp-box ${digit ? 'is-fill' : ''} ${activeOtp === i ? 'is-cur' : ''}`}
                      style={
                        {
                          '--i': i,
                          '--mx': `${(2.5 - i) * 52}px`,
                          '--d': Math.abs(2.5 - i) * 2,
                        } as React.CSSProperties
                      }
                    >
                      <input
                        id={i === 0 ? 'ma-0' : undefined}
                        ref={(el) => {
                          otpRefs.current[i] = el
                        }}
                        className="sl-otp-in"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete={i === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Số thứ ${i + 1}`}
                        value={digit}
                        onFocus={() => setActiveOtp(i)}
                        onBlur={() => setActiveOtp(-1)}
                        onChange={(e) => {
                          if (dangGui || thanhCong) return
                          const v = e.target.value.replace(/\D/g, '')
                          if (!v) {
                            const next = [...maArr]
                            next[i] = ''
                            setMaArr(next)
                            return
                          }
                          const add = digit && v.length > 1 ? v.replace(digit, '') || v : v
                          fillOtp(i, add)
                        }}
                        onPaste={(e) => {
                          const t = e.clipboardData.getData('text')
                          if (!t) return
                          e.preventDefault()
                          if (!dangGui && !thanhCong) fillOtp(i, t)
                        }}
                        onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      />
                      <span className={`sl-otp-g ${digit ? 'is-pop' : ''}`} aria-hidden="true">
                        {digit}
                      </span>
                    </div>
                  ))}
                </div>
                <svg className="sl-otp-ck" viewBox="0 0 60 60" aria-hidden="true">
                  <circle cx="30" cy="30" r="30" />
                  <path d="M18 30.5l8 8L42.5 22" />
                </svg>
              </div>

              <div className={`sl-err-wrap sl-err-center ${loi ? 'is-show' : ''}`}>
                <span role="alert" className="sl-err-text">
                  {loi}
                </span>
              </div>

              <div className="sl-mfa-actions">
                <button type="submit" disabled={dangGui || thanhCong} className="sl-flip">
      <span className="front">
        {dangGui ? (<><i className="sl-spin" aria-hidden="true" />Đang xử lý…</>) : thanhCong ? 'Xin chào!' : 'Xác nhận'}
      </span>
      <span className="back" aria-hidden="true">Vào trang quản trị →</span>
    </button>

                <button type="button" className="sl-back-btn" onClick={quayLaiDangNhap} disabled={dangGui || thanhCong}>
                  Dùng email khác
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </main>
  )
}

function luuVa(p: Phien) {
  luuPhien(p)
  return p
}