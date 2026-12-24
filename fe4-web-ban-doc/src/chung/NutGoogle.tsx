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

  useEffect(() => {
    goiLai.current = onToken
  })

  useEffect(() => {
    const ve = () => {
      const id = window.google?.accounts.id
      if (!id || !khung.current) return
      id.initialize({ client_id: clientId, callback: (r) => goiLai.current(r.credential) })
      id.renderButton(khung.current, { theme: 'outline', size: 'large', text: 'continue_with', locale: 'vi', width: Math.min(400, khung.current.clientWidth) })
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
  return <div className="sl-google" ref={khung} />
}
