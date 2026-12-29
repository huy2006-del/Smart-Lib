import { useEffect, useState } from 'react'
import { BaoKetQua, loiThanhChu, ngayGio, TrangThaiTai } from '../../chung/dung-chung'
import { layTep, taiPdf, type TepIn } from '../services/tep-in'

const CHU_KY_HOI = 2000

const LY_DO: Record<string, string> = {
  FILE_NOT_UPLOADED: 'tệp chưa được tải lên',
  FILE_TOO_LARGE: 'tệp quá lớn',
  FILE_TYPE_MISMATCH: 'nội dung không khớp định dạng',
  FILE_CORRUPTED: 'tệp bị hỏng',
  INFECTED: 'phát hiện mã độc',
  PDF_UNREADABLE: 'không đọc được PDF',
  PDF_EMPTY: 'tệp không có trang nào',
  SCAN_UNAVAILABLE: 'chưa quét được virus, thử lại sau',
}

/** UC-11: xem đúng bản PDF sẽ in. Mở được từ mọi tệp đã tải lên, không riêng tệp gộp. */
export function XemTruocTep({ id, duongIn }: { id: string; duongIn?: (idTep: string) => string }) {
  const [tep, setTep] = useState<TepIn | null>(null)
  const [pdf, setPdf] = useState<string | null>(null)
  const [loi, setLoi] = useState<string | null>(null)
  const [lan, setLan] = useState(0)

  useEffect(() => {
    const dung = new AbortController()
    let hen: ReturnType<typeof setTimeout>
    let url: string | null = null
    setLoi(null)
    async function tai() {
      try {
        const t = await layTep(id)
        if (dung.signal.aborted) return
        setTep(t)
        if (t.status === 'UPLOADING' || t.status === 'PROCESSING') hen = setTimeout(tai, CHU_KY_HOI)
        else if (t.status === 'READY') {
          const b = await taiPdf(id, dung.signal)
          if (dung.signal.aborted) return
          url = URL.createObjectURL(b)
          setPdf(url)
        }
      } catch (e) {
        if (!dung.signal.aborted) setLoi(loiThanhChu(e))
      }
    }
    void tai()
    return () => {
      dung.abort()
      clearTimeout(hen)
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, lan])

  if (loi || !tep)
    return (
      <section>
        <h1>Xem trước tệp</h1>
        <TrangThaiTai loi={loi} taiLai={() => setLan((n) => n + 1)} />
        {loi && (
          <a className="btn btn-secondary" href="#/nhap-tai-lieu">
            Gộp bộ ảnh khác
          </a>
        )}
      </section>
    )

  return (
    <section>
      <div>
        <h1 className="ntl-ten-tep">{tep.original_name}</h1>
        {tep.status === 'READY' && (
          <p className="muted">
            {tep.page_count} trang · Tự xóa lúc {ngayGio(tep.delete_after)} nếu chưa gửi in
          </p>
        )}
      </div>
      {tep.status === 'REJECTED' ? (
        <BaoKetQua kq={{ ok: false, chu: `Tệp bị từ chối: ${LY_DO[tep.reject_reason ?? ''] ?? 'không xử lý được'}. Chọn lại tệp khác.` }} />
      ) : pdf ? (
        // Trình duyệt trên điện thoại thường không hiện PDF trong trang: đưa nút mở thay cho khung trống
        navigator.pdfViewerEnabled ? (
          <iframe className="ntl-pdf card" src={pdf} title={`Xem trước ${tep.original_name}`} />
        ) : (
          <p className="trong muted">Trình duyệt này không hiện PDF trong trang. Bấm “Mở tệp PDF” để xem.</p>
        )
      ) : (
        <p className="trong muted">{tep.status === 'READY' ? 'Đang mở bản xem trước…' : 'Đang xử lý tệp…'}</p>
      )}
      <div className="ntl-gui">
        {duongIn && tep.status === 'READY' && (
          <a className="btn btn-primary" href={duongIn(tep.id)}>
            Tiếp tục in
          </a>
        )}
        {pdf && (
          <a className="btn btn-secondary" href={pdf} target="_blank" rel="noreferrer">
            Mở tệp PDF
          </a>
        )}
        <a className="btn btn-secondary" href="#/nhap-tai-lieu">
          Gộp bộ ảnh khác
        </a>
      </div>
    </section>
  )
}
