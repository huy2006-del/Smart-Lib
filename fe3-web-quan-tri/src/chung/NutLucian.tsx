/* <!-- Lucian UX/UI Prompt #002 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#002 --> */
/* <!-- Lucian UX/UI Prompt #006 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#006 --> */
import { useRef, type MouseEvent, type PointerEvent } from 'react'

interface NutDangNhapProps {
  nhan: string
  dangGui: boolean
  thanhCong: boolean
}

export function NutDangNhap({ nhan, dangGui, thanhCong }: NutDangNhapProps) {
  const nut = useRef<HTMLButtonElement>(null)
  const khung = useRef<HTMLDivElement>(null)
  const chu = useRef<HTMLSpanElement>(null)
  const muiTen = useRef<HTMLSpanElement>(null)

  function dichChuyen(e?: PointerEvent<HTMLDivElement>) {
    if (!nut.current || !khung.current || !chu.current || !muiTen.current) return
    const r = nut.current.getBoundingClientRect()
    const theoChuot = e?.pointerType === 'mouse' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const dx = theoChuot ? e.clientX - r.left - r.width / 2 : 0
    const dy = theoChuot ? e.clientY - r.top - r.height / 2 : 0
    const p = Math.max(0, 1 - Math.hypot(dx, dy) / 240)
    const xy = (x: number, y: number) => `${(dx * x * p).toFixed(1)}px ${(dy * y * p).toFixed(1)}px`
    khung.current.style.translate = xy(.12, .22)
    chu.current.style.translate = xy(.05, .08)
    muiTen.current.style.translate = xy(.1, .14)
  }

  const trangThai = thanhCong ? 'Xin chào!' : dangGui ? 'Đang xử lý…' : ''
  return (
    <div className="ux u002" data-state={trangThai ? 'go' : 'idle'}
      onPointerMove={dichChuyen} onPointerLeave={() => dichChuyen()}>
      <span className="u002-glow" aria-hidden="true" />
      <div ref={khung} className="u002-mag">
        <button ref={nut} type="submit" className="u002-btn" disabled={dangGui || thanhCong} aria-busy={dangGui}>
          <span className="u002-fill" aria-hidden="true" />
          <span className="u002-txt" ref={chu}>
            <span>{nhan}</span>
            <span aria-hidden="true">{trangThai}</span>
          </span>
          <span className="u002-orb" ref={muiTen} aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
            <svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
          </span>
        </button>
      </div>
      <span className="u002-live" aria-live="polite">{trangThai}</span>
    </div>
  )
}

// Bắt sự kiện ở khung để cả nút trong bảng và hộp thoại dùng chung phản hồi.
export function gonMuc(e: MouseEvent<HTMLElement>) {
  if (!(e.target instanceof Element) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const btn = e.target.closest<HTMLElement>('button:not(:disabled, .lien-ket, .bo-qua), a.btn')
  if (!btn || !btn.offsetWidth) return
  const r = btn.getBoundingClientRect()
  const k = r.width / btn.offsetWidth || 1
  const w = btn.offsetWidth, h = btn.offsetHeight
  const x = e.detail ? (e.clientX - r.left) / k : w / 2
  const y = e.detail ? (e.clientY - r.top) / k : h / 2
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y))
  // Dùng ::after để React có thể đổi nhãn khi đang gửi mà không xóa hiệu ứng.
  btn.style.setProperty('--ink-x', x + 'px')
  btn.style.setProperty('--ink-y', y + 'px')
  btn.style.setProperty('--ink-scale', (far / 10 + .4).toFixed(2))
  delete btn.dataset.ink
  void btn.offsetWidth
  btn.dataset.ink = 'on'
}
