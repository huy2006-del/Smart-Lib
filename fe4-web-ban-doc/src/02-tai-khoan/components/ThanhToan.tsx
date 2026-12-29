import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { BaoKetQua, HopThoai, type KetQua, ngayGio, tien } from '../../chung/dung-chung'
import { type KhoanPhat, layPhat, type PhieuThanhToan } from '../services/tai-khoan'

const CHU_KY_HOI = 3000

/**
 * UC-17: quét VietQR hoặc mở MoMo, rồi chờ BE 2 báo BE 1 đã nhận tiền. Trình duyệt không tự kết luận "đã trả":
 * chỉ tin trạng thái PAID đọc lại từ BE 1.
 */
export function ThanhToan({ phat, phieu, onXong }: { phat: KhoanPhat; phieu: PhieuThanhToan; onXong: (r: KetQua) => void }) {
  const [cach, setCach] = useState<'vietqr' | 'momo'>(phieu.qr_content ? 'vietqr' : 'momo')
  const [hetHan, setHetHan] = useState(false)
  const [loi, setLoi] = useState<string | null>(null)
  const [dangThu, setDangThu] = useState(false)
  const goiXong = useRef(onXong)
  goiXong.current = onXong
  // Chỉ mở liên kết https do cổng thanh toán trả về
  const lienKet = phieu.pay_url?.startsWith('https://') ? phieu.pay_url : null

  useEffect(() => {
    let dung = false
    let hen: ReturnType<typeof setTimeout>
    async function hoi() {
      const quaHan = Date.now() >= Date.parse(phieu.expires_at)
      try {
        const f = (await layPhat()).find((x) => x.id === phat.id)
        if (dung) return
        if (f?.status === 'PAID') return goiXong.current({ ok: true, chu: `Đã nhận ${tien(f.amount)}. Khoản phạt đã thanh toán.` })
        if (f?.status === 'WAIVED') return goiXong.current({ ok: true, chu: 'Khoản phạt đã được miễn, bạn không cần trả nữa.' })
        // Hỏi thêm một lần sau giờ hết hạn rồi mới kết luận, phòng khi tiền tới sát giờ
        if (quaHan) return setHetHan(true)
      } catch {
        // Mất mạng thoáng qua: lần hỏi sau thử lại
        if (dung) return
      }
      hen = setTimeout(hoi, CHU_KY_HOI)
    }
    void hoi()
    return () => {
      dung = true
      clearTimeout(hen)
    }
  }, [phat.id, phieu.expires_at])

  async function traThu() {
    setDangThu(true)
    setLoi(null)
    try {
      const res = await fetch('/__thu/tra-phat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fine_id: phat.id, payment_ref: phieu.payment_ref, amount: Number(phat.amount) }),
      })
      if (!res.ok) throw new Error((await res.json()).message)
      // Thành công thì vòng hỏi trạng thái ở trên tự nhận ra và đóng hộp thoại
    } catch (e) {
      setLoi(`Giao dịch thử không thành công: ${e instanceof Error ? e.message : e}. Khoản phạt vẫn chưa trả.`)
      setDangThu(false)
    }
  }

  const dong = () =>
    onXong({
      ok: false,
      chu: hetHan
        ? 'Giao dịch đã hết hạn. Khoản phạt vẫn chưa trả.'
        : 'Chưa nhận được tiền nên khoản phạt vẫn chưa trả. Nếu bạn đã chuyển khoản, trạng thái sẽ tự cập nhật khi thư viện nhận được.',
    })

  return (
    <HopThoai tieuDe={`Trả ${tien(phat.amount)}`} onDong={dong}>
      {hetHan ? (
        <BaoKetQua kq={{ ok: false, chu: 'Giao dịch đã hết hạn, chưa nhận được tiền. Đóng cửa sổ này rồi thử lại sau.' }} />
      ) : (
        <div className="thanh-toan">
          {phieu.qr_content && lienKet && (
            <div className="seg" role="group" aria-label="Cách thanh toán">
              <button aria-pressed={cach === 'vietqr'} onClick={() => setCach('vietqr')}>
                VietQR
              </button>
              <button aria-pressed={cach === 'momo'} onClick={() => setCach('momo')}>
                MoMo
              </button>
            </div>
          )}
          {cach === 'vietqr' && phieu.qr_content && (
            <div className="qr">
              <QRCodeSVG value={phieu.qr_content} size={200} marginSize={2} title="Mã VietQR để trả phí phạt" />
              <p className="sm">Mở app ngân hàng và quét mã này.</p>
            </div>
          )}
          {cach === 'momo' && lienKet && (
            <a className="btn btn-primary btn-block" href={lienKet} target="_blank" rel="noreferrer">
              Mở MoMo để trả
            </a>
          )}
          <p className="sm muted" role="status">
            Đang chờ thanh toán. Hết hạn lúc {ngayGio(phieu.expires_at)}.
          </p>
          {import.meta.env.DEV && import.meta.env.VITE_TEST_PAYMENT && (
            <div className="thu">
              <p className="sm">Bản thử: mã QR và liên kết MoMo là dữ liệu giả, không chuyển tiền thật.</p>
              <button className="btn btn-sm btn-secondary" disabled={dangThu} onClick={() => void traThu()}>
                {dangThu ? 'Đang xác nhận…' : 'Giả lập đã trả tiền'}
              </button>
            </div>
          )}
          <BaoKetQua kq={loi ? { ok: false, chu: loi } : null} />
        </div>
      )}
    </HopThoai>
  )
}
