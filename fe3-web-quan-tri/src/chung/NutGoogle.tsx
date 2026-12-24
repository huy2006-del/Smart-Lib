import { useEffect, useRef, useState } from 'react'

/** Nút "Đăng nhập bằng Google" (Google Identity Services). Trả về ID token để gửi cho BE 1. */
interface GoogleId {
  initialize: (c: { client_id: string; callback: (r: { credential: string }) => void }) => void
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

const SRC = 'https://accounts.google.com/gsi/client'

export function NutGoogle({ clientId, onToken }: { clientId: string; onToken: (idToken: string) => void }) {
  const khung = useRef<HTMLDivElement>(null)
  const goiLai = useRef(onToken)
  const [loi, setLoi] = useState(false)
  const vo = useRef<HTMLDivElement>(null)

  // Kéo giãn nút thật (400x40) cho khít nút hiển thị
  useEffect(() => {
    const o = vo.current
    if (!o) return
    const ro = new ResizeObserver(() => {
      if (khung.current) khung.current.style.transform = `scale(${o.offsetWidth / 400}, ${o.offsetHeight / 40})`
    })
    ro.observe(o)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    goiLai.current = onToken
  })

  useEffect(() => {
    const ve = () => {
      const id = window.google?.accounts.id
      if (!id || !khung.current) return
      id.initialize({ client_id: clientId, callback: (r) => goiLai.current(r.credential) })
      id.renderButton(khung.current, { theme: 'outline', size: 'large', text: 'continue_with', locale: 'vi', width: 400 })
    }
    if (window.google) {
      ve()
      return
    }
    let script = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`)
    if (!script) {
      script = document.createElement('script')
      script.src = SRC
      script.async = true
      document.head.appendChild(script)
    }
    const hong = () => setLoi(true)
    script.addEventListener('load', ve)
    script.addEventListener('error', hong)
    return () => {
      script.removeEventListener('load', ve)
      script.removeEventListener('error', hong)
    }
  }, [clientId])

  if (loi) return <p role="alert">Không tải được đăng nhập Google. Kiểm tra mạng rồi tải lại trang.</p>
  // Google không cho đổi CSS nút của họ: vẽ nút lật riêng, phủ nút thật (trong suốt) lên trên
  return (
    <div className="sl-flip light sl-google" ref={vo}>
      <span className="front" aria-hidden="true">
        <svg aria-hidden="true" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Tiếp tục với Google
      </span>
      <span className="back" aria-hidden="true">Email @truong.edu.vn</span>
      <div className="sl-google-that" ref={khung} />
    </div>
  )
}
