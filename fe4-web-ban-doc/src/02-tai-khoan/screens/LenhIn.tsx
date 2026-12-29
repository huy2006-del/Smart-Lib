import { goi } from '../../chung/api'
import { ngayGio, tien, TrangThaiTai, useTai } from '../../chung/dung-chung'

interface Quota {
  year_month: string
  granted: number
  remaining: number
  held: number
  eligible: boolean
}

interface Job {
  id: string
  code: string
  original_name: string | null
  created_at: string
  status: string
  sheets_printed: number
  sheets_planned: number
  amount_captured: number
  amount_refunded: number
}

const statuses: Record<string, string> = {
  AWAITING_PAYMENT: 'Chờ thanh toán', PENDING_HOLD: 'Đang giữ tiền', HOLD_FAILED: 'Không giữ được tiền',
  HELD: 'Chờ nhả lệnh', RELEASED: 'Đã chuyển đến máy', PRINTING: 'Đang in', COMPLETED: 'Đã in',
  PARTIAL: 'In một phần', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn', FAILED: 'In lỗi',
}

const load = () => Promise.all([goi<Quota>('/me/free-quota'), goi<Job[]>('/me/print-jobs')])

export function LenhIn() {
  const { data, loi, taiLai } = useTai(load)
  if (!data || loi) return <TrangThaiTai loi={loi} taiLai={taiLai} />
  const [quota, jobs] = data
  return <section>
    <div className="row between tieu-de">
      <h1>Lệnh in</h1>
      <button className="btn btn-secondary btn-sm" onClick={() => void taiLai()}>Làm mới</button>
    </div>
    <p className="muted">{quota.year_month} · {quota.eligible
      ? `Còn ${quota.remaining}/${quota.granted} tờ miễn phí · Đang giữ ${quota.held} tờ`
      : 'Không áp dụng hạn mức miễn phí'}</p>
    {!jobs.length ? <p>Chưa có lệnh in.</p> : <ul className="ds">
      {jobs.map(job => <li key={job.id} className="card dong">
        <div className="dong-chinh">
          <h2 className="book-title">{job.original_name || job.code}</h2>
          <p className="sm muted">{job.code} · {ngayGio(job.created_at)}</p>
        </div>
        <div className="dong-han">
          <strong>{statuses[job.status] ?? job.status}</strong>
          <span className="sm">Đã in {job.sheets_printed}/{job.sheets_planned} tờ</span>
        </div>
        <div>Đã thu {tien(job.amount_captured)}
          {job.amount_refunded > 0 && <p>Đã hoàn {tien(job.amount_refunded)}</p>}
        </div>
      </li>)}
    </ul>}
  </section>
}
