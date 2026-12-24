import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ngayGio, ThongBao, useThaoTac } from '../../chung/dung-chung'

interface YeuCau {
  id: string
  kind: string
  reason: string | null
  created_at: string
  student_code: string | null
  full_name: string
}

const LOAI: Record<string, string> = { DELETE: 'Xóa dữ liệu', EXPORT: 'Xuất dữ liệu' }

/** UC-49 Yêu cầu dữ liệu cá nhân (chỉ quản trị xử lý, chốt 16/12).
 * Duyệt xóa chỉ được khi bạn đọc không còn sách mượn, phạt chưa trả hay lệnh in đang chạy (BE kiểm tra). */
export function YeuCauDuLieu() {
  const t = useThaoTac()
  const [ds, setDs] = useState<YeuCau[]>([])
  const [ghiChu, setGhiChu] = useState('')

  const taiLai = useCallback(async () => {
    const r = await t.lam(() => goi<YeuCau[]>('/admin/data-requests'))
    if (r) setDs(r)
  }, [t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  async function xuLy(y: YeuCau, approve: boolean) {
    const r = await t.lam(
      () => goi(`/admin/data-requests/${y.id}/process`, { method: 'POST', body: { approve, note: ghiChu || null } }),
      () => `Đã ${approve ? 'duyệt' : 'từ chối'} yêu cầu của ${y.full_name}`,
    )
    if (r !== undefined) {
      setGhiChu('')
      await taiLai()
    }
  }

  return (
    <section>
      <h2>Yêu cầu dữ liệu cá nhân</h2>
      <input
        aria-label="Ghi chú xử lý"
        placeholder="Ghi chú gửi bạn đọc (không bắt buộc)"
        value={ghiChu}
        onChange={(e) => setGhiChu(e.target.value)}
        className="rong"
      />
      <ThongBao t={t} />
      <Bang aria-label="Yêu cầu dữ liệu">
        <thead>
          <tr>
            <th>Gửi lúc</th>
            <th>Bạn đọc</th>
            <th>Loại</th>
            <th>Lý do</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ds.map((y) => (
            <tr key={y.id}>
              <td>{ngayGio(y.created_at)}</td>
              <td>
                {y.full_name} {y.student_code && `· ${y.student_code}`}
              </td>
              <td>{LOAI[y.kind] ?? y.kind}</td>
              <td>{y.reason}</td>
              <td className="nut">
                <button onClick={() => xuLy(y, true)}>Duyệt</button>
                <button className="phu" onClick={() => xuLy(y, false)}>
                  Từ chối
                </button>
              </td>
            </tr>
          ))}
          {ds.length === 0 && (
            <tr>
              <td colSpan={5} className="phu">
                Không có yêu cầu nào đang chờ.
              </td>
            </tr>
          )}
        </tbody>
      </Bang>
    </section>
  )
}
