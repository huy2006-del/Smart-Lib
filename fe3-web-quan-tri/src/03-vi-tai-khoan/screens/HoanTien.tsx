import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ChonCoSo, ngayGio, ngayIso, Nhan, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'

interface KiemTraHoan {
  job_id: string
  max_amount: number
  amount: number
  free_sheets: number
  has_error_log: boolean
  events: { event_type: string; sheets: number | null; detail: unknown; occurred_at: string }[]
  reader_30d: { count: number; total: number; limit_count: number; limit_amount: number }
  allowed_for_librarian: boolean
  requires_admin: boolean
  reasons: string[]
}

interface DongHoan {
  id: string
  job_id: string
  job_code: string
  amount: number
  free_sheets: number
  reason: string
  has_error_log: boolean
  transfer_status: 'BY_BE2' | 'PENDING' | 'DONE' | 'NONE'
  created_at: string
  student_code: string | null
  full_name: string | null
  requested_by_name: string | null
  approved_by_name: string | null
}

const LY_DO: Record<string, string> = {
  JOB_NOT_FINISHED: 'Lệnh chưa in xong',
  REFUND_ALREADY_DONE: 'Lệnh đã được hoàn tiền',
  REFUND_EXCEEDS_JOB: 'Số tiền vượt số đã trừ',
  SELF_REFUND: 'Không được tự hoàn cho mình',
  NEEDS_ADMIN_NO_ERROR_LOG: 'Không có log lỗi từ máy in, cần quản trị duyệt',
  NEEDS_ADMIN_READER_LIMIT: 'Bạn đọc vượt hạn mức hoàn 30 ngày, cần quản trị duyệt',
}

const CHUYEN_TIEN: Record<DongHoan['transfer_status'], [string, 'tot' | 'cho' | 'thuong']> = {
  DONE: ['Đã hoàn về nguồn', 'tot'],
  PENDING: ['Đang chờ BE 2, tự thử lại', 'cho'],
  BY_BE2: ['BE 2 tự hoàn', 'thuong'],
  NONE: ['Chỉ hoàn tờ miễn phí', 'thuong'],
}

/** SQ-07 Hoàn tiền in lỗi cho một lệnh: xem log máy in, hạn mức 30 ngày, rồi ghi nhận.
 * Có log lỗi và trong hạn mức thì thủ thư tự làm; ngược lại cần quản trị viên (quản trị tự duyệt luôn). */
export function FormHoanTien({ jobId, laQuanTri, onXong }: { jobId: string; laQuanTri: boolean; onXong: () => void }) {
  const t = useThaoTac()
  const [chk, setChk] = useState<KiemTraHoan | null>(null)
  const [soTien, setSoTien] = useState('')
  const [lyDo, setLyDo] = useState('')

  useEffect(() => {
    t.lam(() => goi<KiemTraHoan>(`/admin/print-jobs/${jobId}/refund-check`)).then((c) => {
      if (c) {
        setChk(c)
        setSoTien(String(c.max_amount))
      }
    })
  }, [jobId, t.lam])

  if (!chk) return <ThongBao t={t} />
  // Quản trị tự duyệt nên các lý do "cần quản trị" không chặn quản trị
  const chan = chk.reasons.filter((r) => !(laQuanTri && r.startsWith('NEEDS_ADMIN')))

  return (
    <div className="o" data-testid="form-hoan-tien">
      <h4>Hoàn tiền lệnh in</h4>
      <p>
        Đã trừ {tien(chk.max_amount)}
        {chk.free_sheets > 0 && `, hoàn lại ${chk.free_sheets} tờ miễn phí`} ·{' '}
        {chk.has_error_log ? <Nhan loai="tot">Có log lỗi máy in</Nhan> : <Nhan loai="cho">Không có log lỗi</Nhan>} · Bạn
        đọc đã được hoàn {chk.reader_30d.count}/{chk.reader_30d.limit_count} lần, {tien(chk.reader_30d.total)}/
        {tien(chk.reader_30d.limit_amount)} trong 30 ngày
      </p>
      {chk.events.length > 0 && (
        <ul className="nhat-ky">
          {chk.events.map((e, i) => (
            <li key={i}>
              {ngayGio(e.occurred_at)} · {e.event_type}
              {e.sheets != null && ` · ${e.sheets} tờ`}
            </li>
          ))}
        </ul>
      )}
      {chan.length > 0 && (
        <p className="loi" role="alert">
          {chan.map((r) => LY_DO[r] ?? r).join('. ')}
        </p>
      )}
      <form
        className="hang"
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await t.lam(
            () =>
              goi<{ amount: number; transfer_status: DongHoan['transfer_status'] }>(`/admin/print-jobs/${jobId}/refunds`, {
                method: 'POST',
                body: { amount: Number(soTien), reason: lyDo },
              }),
            (x) => `Đã ghi nhận hoàn ${tien(x.amount)} · ${CHUYEN_TIEN[x.transfer_status][0]}`,
          )
          if (r) onXong()
        }}
      >
        <input
          aria-label="Số tiền hoàn"
          type="number"
          min={0}
          max={chk.max_amount}
          value={soTien}
          onChange={(e) => setSoTien(e.target.value)}
          required
        />
        <input
          aria-label="Lý do hoàn"
          placeholder="Ví dụ: kẹt giấy tờ thứ 5"
          value={lyDo}
          onChange={(e) => setLyDo(e.target.value)}
          minLength={3}
          required
        />
        <button type="submit" disabled={chan.length > 0 || t.dangChay}>
          Ghi nhận hoàn tiền
        </button>
      </form>
      <ThongBao t={t} />
    </div>
  )
}

/** Danh sách hoàn tiền in lỗi để kế toán / thủ thư đối chiếu (không có tên file). */
export function DanhSachHoanTien() {
  const coSo = useCoSo()
  const t = useThaoTac()
  const homNay = new Date()
  const [tu, setTu] = useState(ngayIso(new Date(homNay.getFullYear(), homNay.getMonth(), 1)))
  const [den, setDen] = useState(ngayIso(homNay))
  const [ds, setDs] = useState<DongHoan[]>([])

  const taiLai = useCallback(async () => {
    if (!coSo.chon) return
    const r = await t.lam(() => goi<DongHoan[]>(`/admin/print-refunds?campus_id=${coSo.chon}&from=${tu}&to=${den}`))
    if (r) setDs(r)
  }, [coSo.chon, tu, den, t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  const tong = ds.reduce((s, x) => s + Number(x.amount), 0)

  return (
    <section>
      <div className="tieu-de">
        <h2>Hoàn tiền in lỗi</h2>
        <ChonCoSo coSo={coSo} />
      </div>
      <div className="hang">
        <label>
          Từ ngày <input type="date" value={tu} onChange={(e) => setTu(e.target.value)} />
        </label>
        <label>
          Đến ngày <input type="date" value={den} onChange={(e) => setDen(e.target.value)} />
        </label>
      </div>
      <ThongBao t={t} />
      <p>
        {ds.length} lần hoàn · tổng <strong data-testid="tong-hoan">{tien(tong)}</strong>
      </p>
      <Bang aria-label="Danh sách hoàn tiền">
        <thead>
          <tr>
            <th>Thời gian</th>
            <th>Lệnh</th>
            <th>Bạn đọc</th>
            <th>Lý do</th>
            <th>Người ghi / duyệt</th>
            <th>Chuyển tiền</th>
            <th className="so">Số tiền</th>
          </tr>
        </thead>
        <tbody>
          {ds.map((x) => (
            <tr key={x.id}>
              <td>{ngayGio(x.created_at)}</td>
              <td>{x.job_code}</td>
              <td>
                {x.full_name} {x.student_code && `· ${x.student_code}`}
              </td>
              <td>
                {x.reason}
                {!x.has_error_log && ' (không có log lỗi)'}
              </td>
              <td>
                {x.requested_by_name}
                {x.approved_by_name && ` / ${x.approved_by_name}`}
              </td>
              <td>
                <Nhan loai={CHUYEN_TIEN[x.transfer_status][1]}>{CHUYEN_TIEN[x.transfer_status][0]}</Nhan>
              </td>
              <td className="so">{tien(Number(x.amount))}</td>
            </tr>
          ))}
          {ds.length === 0 && (
            <tr>
              <td colSpan={7} className="phu">
                Chưa có lần hoàn tiền nào trong khoảng này.
              </td>
            </tr>
          )}
        </tbody>
      </Bang>
    </section>
  )
}
