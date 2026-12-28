import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { FormHoanTien } from '../../03-vi-tai-khoan/screens/HoanTien'
import { goi } from '../../chung/api'
import { ChonCoSo, ngayGio, ngayIso, Nhan, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'

interface LenhInDong {
  id: string
  code: string
  status: string
  status_reason: string | null
  copies: number
  paper_size: string
  color: boolean
  duplex: boolean
  sheets_planned: number
  sheets_printed: number | null
  free_sheets_used: number
  amount_captured: number | null
  amount_refunded: number | null
  printer_name: string | null
  incident_mode: boolean
  created_at: string
  student_code: string | null
  full_name: string | null
}

interface LenhTreo {
  id: string
  code: string
  campus_id: string
  printer_name: string | null
  released_at: string
  sheets_printed: number | null
  sheets_planned: number
}

export const TRANG_THAI_IN: Record<string, [string, 'tot' | 'xau' | 'cho' | 'thuong']> = {
  AWAITING_PAYMENT: ['Chờ thanh toán', 'cho'],
  PENDING_HOLD: ['Đang giữ tiền', 'cho'],
  HELD: ['Chờ nhả tại máy', 'cho'],
  RELEASED: ['Đã nhả', 'thuong'],
  PRINTING: ['Đang in', 'thuong'],
  COMPLETED: ['Hoàn tất', 'tot'],
  PARTIAL: ['In lỗi một phần', 'xau'],
  EXPIRED: ['Hết hạn', 'thuong'],
  CANCELLED: ['Đã hủy', 'thuong'],
  HOLD_FAILED: ['Giữ tiền lỗi', 'xau'],
}

/** UC-32 Theo dõi lệnh in tại cơ sở (không hiện tên/nội dung file), lệnh treo, và mở form hoàn tiền in lỗi. */
export function LenhIn({ laQuanTri, duocHoan }: { laQuanTri: boolean; duocHoan: boolean }) {
  const coSo = useCoSo()
  const t = useThaoTac()
  const [trangThai, setTrangThai] = useState('')
  const [ngayXem, setNgayXem] = useState(ngayIso(new Date()))
  const [ds, setDs] = useState<LenhInDong[]>([])
  const [treo, setTreo] = useState<LenhTreo[]>([])
  const [moHoan, setMoHoan] = useState<string | null>(null)

  const taiLai = useCallback(async () => {
    if (!coSo.chon) return
    const tt = trangThai ? `&status=${trangThai}` : ''
    const r = await t.lam(() =>
      Promise.all([
        goi<LenhInDong[]>(`/admin/print-jobs?campus_id=${coSo.chon}${tt}&from=${ngayXem}&to=${ngayXem}`),
        laQuanTri || duocHoan ? goi<LenhTreo[]>('/admin/print-jobs/stuck').catch(() => []) : Promise.resolve([]),
      ]),
    )
    if (r) {
      setDs(r[0])
      setTreo(r[1].filter((x) => x.campus_id === coSo.chon))
    }
  }, [coSo.chon, trangThai, ngayXem, laQuanTri, duocHoan, t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  return (
    <section>
      <div className="tieu-de">
        <h2>Lệnh in tại cơ sở</h2>
        <ChonCoSo coSo={coSo} />
      </div>

      {treo.length > 0 && (
        <div className="bang-bao" role="status" data-testid="lenh-treo">
          <strong>{treo.length} lệnh treo</strong> đã nhả quá 2 giờ mà máy in chưa báo kết quả:{' '}
          {treo.map((x) => `${x.code} (${x.printer_name ?? 'máy ?'})`).join(', ')}. Kiểm tra máy in; hệ thống không tự trừ
          tiền các lệnh này.
        </div>
      )}

      <div className="hang">
        <select aria-label="Trạng thái" value={trangThai} onChange={(e) => setTrangThai(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(TRANG_THAI_IN).map(([k, [ten]]) => (
            <option key={k} value={k}>
              {ten}
            </option>
          ))}
        </select>
        <input aria-label="Ngày" type="date" value={ngayXem} onChange={(e) => setNgayXem(e.target.value)} />
        <button className="phu" onClick={taiLai}>
          Tải lại
        </button>
      </div>
      <ThongBao t={t} />

      <Bang aria-label="Lệnh in">
        <thead>
          <tr>
            <th>Mã lệnh</th>
            <th>Giờ gửi</th>
            <th>Bạn đọc</th>
            <th>Thông số</th>
            <th className="so">Tờ in / dự kiến</th>
            <th className="so">Đã trừ</th>
            <th>Trạng thái</th>
            {duocHoan && <th />}
          </tr>
        </thead>
        <tbody>
          {ds.map((j) => {
            const [ten, loai] = TRANG_THAI_IN[j.status] ?? [j.status, 'thuong']
            const hoanDuoc = ['COMPLETED', 'PARTIAL'].includes(j.status) && !Number(j.amount_refunded)
            return (
              <tr key={j.id}>
                <td>{j.code}</td>
                <td>{ngayGio(j.created_at)}</td>
                <td>
                  {j.full_name} {j.student_code && `· ${j.student_code}`}
                </td>
                <td>
                  {j.copies} bản · {j.paper_size} · {j.color ? 'màu' : 'đen trắng'}
                  {j.duplex && ' · 2 mặt'}
                  {j.incident_mode && ' · sự cố'}
                </td>
                <td className="so">
                  {j.sheets_printed ?? 0} / {j.sheets_planned}
                </td>
                <td className="so">
                  {tien(Number(j.amount_captured))}
                  {Number(j.amount_refunded) > 0 && ` (hoàn ${tien(Number(j.amount_refunded))})`}
                </td>
                <td>
                  <Nhan loai={loai}>{ten}</Nhan>
                  {j.status_reason && <div className="phu nho">{j.status_reason}</div>}
                </td>
                {duocHoan && (
                  <td>
                    {hoanDuoc && (
                      <button className="phu" onClick={() => setMoHoan(moHoan === j.id ? null : j.id)}>
                        Hoàn tiền
                      </button>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
          {ds.length === 0 && (
            <tr>
              <td colSpan={duocHoan ? 8 : 7} className="phu">
                Không có lệnh in nào.
              </td>
            </tr>
          )}
        </tbody>
      </Bang>

      {moHoan && (
        <FormHoanTien
          key={moHoan}
          jobId={moHoan}
          laQuanTri={laQuanTri}
          onXong={() => {
            taiLai()
          }}
        />
      )}
    </section>
  )
}
