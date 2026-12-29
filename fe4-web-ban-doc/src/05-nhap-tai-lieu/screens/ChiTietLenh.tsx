import { type ReactNode, useEffect } from 'react'
import { ngayGio, Nhan, tien, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { layChiTietLenh, layCoSo, type LenhIn, type SuKien, TRANG_THAI } from '../services/lenh-in'

const CHU_KY_HOI = 5000

const SU_KIEN: Record<SuKien['event_type'], string> = {
  RELEASED: 'Máy in đã nhận lệnh',
  PROGRESS: 'Đang in',
  JAM: 'Máy bị kẹt giấy',
  OUT_OF_TONER: 'Máy hết mực',
  ERROR: 'Máy in báo lỗi',
  DONE: 'In xong',
}

const LY_DO: Record<string, string> = {
  USER_CANCELLED: 'Bạn đã hủy lệnh này.',
  PAYMENT_FAILED: 'Thanh toán không thành công nên lệnh đã hủy.',
  PAYMENT_UNAVAILABLE: 'Cổng thanh toán bận nên lệnh đã hủy. Bạn có thể gửi lại lệnh mới.',
  INSUFFICIENT_FUNDS: 'Số dư ví không đủ.',
  WALLET_UNAVAILABLE: 'Ví đang bận, chưa giữ được tiền.',
  JAM: 'Máy bị kẹt giấy.',
  OUT_OF_TONER: 'Máy hết mực.',
  ERROR: 'Máy in báo lỗi.',
}

/** Một câu cho bạn đọc biết lệnh đang ở đâu và cần làm gì. */
function moTa(l: LenhIn): string | null {
  const lyDo = LY_DO[l.status_reason ?? ''] ?? ''
  const han = l.expires_at && ngayGio(l.expires_at)
  switch (l.status) {
    case 'AWAITING_PAYMENT':
      return han && `Cần thanh toán trước ${han}, quá giờ lệnh sẽ tự hủy.`
    case 'HELD':
      return `Đến máy in của thư viện và quét mã QR trên máy bằng ứng dụng${han ? ` trước ${han}` : ''}.`
    case 'PARTIAL':
      return `${lyDo} Đã in ${l.sheets_printed}/${l.sheets_planned} tờ, bạn chỉ trả tiền phần đã in.`.trim()
    case 'EXPIRED':
      return 'Lệnh quá hạn nên không in được nữa.'
    default:
      return lyDo || null
  }
}

/** UC-16: thông tin, tiền và nhật ký máy in của một lệnh. Tự cập nhật tới khi lệnh kết thúc. */
export function ChiTietLenh({ id }: { id: string }) {
  const { data: l, loi, taiLai } = useTai(() => layChiTietLenh(id))
  const coSo = useTai(layCoSo)
  const dangChay = !!l && !TRANG_THAI[l.status]?.xong

  useEffect(() => {
    if (!dangChay) return
    const hen = setInterval(() => void taiLai(), CHU_KY_HOI)
    return () => clearInterval(hen)
  }, [dangChay, taiLai])

  if (!l)
    return (
      <section>
        <h1>Chi tiết lệnh in</h1>
        <TrangThaiTai loi={loi} taiLai={taiLai} />
      </section>
    )

  const t = TRANG_THAI[l.status]
  const mo = moTa(l)
  const toMienPhi = t?.xong ? l.free_sheets_used : l.free_sheets_held
  const dong: [string, ReactNode][] = [
    ['Cơ sở', coSo.data?.find((c) => c.id === l.campus_id)?.name],
    ['Máy in', l.printer_name],
    ['Bản in', `${l.copies} bản · ${l.paper_size} · ${l.color === 'COLOR' ? 'màu' : 'đen trắng'} · ${l.duplex ? 'hai mặt' : 'một mặt'}`],
    ['Trang', l.page_range || 'Tất cả'],
    ['Số tờ', `Đã in ${l.sheets_printed}/${l.sheets_planned}`],
    ['Tờ miễn phí', toMienPhi > 0 && `${toMienPhi} tờ`],
    ['Tiền in', l.incident_mode ? 'Miễn phí do thư viện đang có sự cố' : tien(l.amount_held)],
    ['Đã trả', l.payment_mode === 'PER_JOB' ? Number(l.amount_paid) > 0 && tien(l.amount_paid) : t?.xong && tien(l.amount_captured)],
    ['Đã hoàn', Number(l.amount_refunded) > 0 && tien(l.amount_refunded)],
    ['Gửi lúc', ngayGio(l.created_at)],
    ['Kết thúc', l.finished_at && ngayGio(l.finished_at)],
  ]

  return (
    <section>
      <div className="row between ntl-dau">
        <div>
          <h1>Lệnh {l.code}</h1>
          {l.original_name && <p className="muted ntl-ten-tep">{l.original_name}</p>}
        </div>
        <span role="status">
          <Nhan loai={t?.loai ?? 'neutral'}>{t?.ten ?? l.status}</Nhan>
        </span>
      </div>
      {loi && <TrangThaiTai loi={`${loi}. Đang hiện thông tin lần tải trước.`} taiLai={taiLai} />}
      {mo && <p>{mo}</p>}

      <dl className="card kv ntl-kv">
        {dong
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>

      {l.events.length > 0 && (
        <>
          <h2>Nhật ký máy in</h2>
          <ol className="card ntl-nk">
            {l.events.map((e) => (
              <li key={e.event_id}>
                <span className="sm muted num">{ngayGio(e.occurred_at)}</span>
                <span>
                  {SU_KIEN[e.event_type] ?? e.event_type}
                  {e.sheets > 0 && `, ${e.sheets} tờ`}
                  {e.detail && <span className="sm muted"> · {e.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}

      <div className="ntl-gui">
        {/* Lệnh kết thúc thì BE 1 xóa tệp ngay nên không còn gì để xem */}
        {dangChay && (
          <a className="btn btn-secondary" href={`#/nhap-tai-lieu/${l.file_id}`}>
            Xem tệp in
          </a>
        )}
        <a className="btn btn-secondary" href="#/lenh-in">
          Tất cả lệnh in
        </a>
      </div>
    </section>
  )
}
