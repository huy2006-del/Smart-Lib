import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useRef, useState } from 'react'
import { goi, LoiApi } from '../../chung/api'
import { ChonCoSo, ngayGio, Nhan, ThongBao, useCoSo, useThaoTac } from '../../chung/dung-chung'
import '../components/thu-vien.css'

export interface XungDotOfflineItem {
  id: string
  client_txn_id: string
  campus_id: string
  payload: {
    client_txn_id?: string
    type?: 'BORROW' | 'RETURN' | string
    reader?: string | null
    barcode?: string
    occurred_at?: string
  }
  reason: string
  submitted_by: string | null
  resolved_at: string | null
  resolved_by: string | null
  resolution: string | null
  created_at: string
}

export const LY_DO_XUNG_DOT: Record<string, string> = {
  COPY_ON_LOAN: 'Sách đang có lượt mượn mở khác',
  NO_OPEN_LOAN: 'Cuốn sách này không có lượt mượn đang mở',
  COPY_NOT_FOUND: 'Không tìm thấy sách với mã vạch này',
  READER_NOT_FOUND: 'Không tìm thấy bạn đọc theo mã số / mã thẻ',
  ACCOUNT_INACTIVE: 'Tài khoản bạn đọc đang bị khóa hoặc ngừng hoạt động',
  WRONG_CAMPUS: 'Sách không thuộc cơ sở đang thao tác',
  NO_POLICY: 'Chưa có chính sách mượn cho nhóm bạn đọc và loại tài liệu này',
  INVALID_TIME: 'Thời điểm giao dịch không hợp lệ',
  NOT_FOUND: 'Không tìm thấy dữ liệu liên quan',
}

function thongDiepLoi(e: unknown): string {
  if (e instanceof LoiApi) return e.message
  if (!navigator.onLine || e instanceof TypeError || e instanceof SyntaxError) {
    return 'Không thể kết nối máy chủ. Vui lòng kiểm tra mạng rồi thử lại.'
  }
  return String(e)
}

interface XungDotProps {
  coSo?: ReturnType<typeof useCoSo>
  onDaXuLy?: (soConLai: number) => void
  onQuayLai?: () => void
  phienDongBo?: number
}

/** SQ-09 / AD-31: Danh sách giao dịch offline bị xung đột chờ thủ thư kiểm tra và đánh dấu đã xử lý. */
export function XungDotOffline({ coSo, onDaXuLy, onQuayLai, phienDongBo }: XungDotProps) {
  return coSo ? (
    <XungDotOfflineNoiDung coSo={coSo} onDaXuLy={onDaXuLy} onQuayLai={onQuayLai} phienDongBo={phienDongBo} />
  ) : (
    <XungDotOfflineTuQuan onDaXuLy={onDaXuLy} onQuayLai={onQuayLai} phienDongBo={phienDongBo} />
  )
}

function XungDotOfflineTuQuan(props: Omit<XungDotProps, 'coSo'>) {
  const coSo = useCoSo()
  return <XungDotOfflineNoiDung coSo={coSo} {...props} />
}

function XungDotOfflineNoiDung({
  coSo,
  onDaXuLy,
  onQuayLai,
  phienDongBo,
}: {
  coSo: ReturnType<typeof useCoSo>
  onDaXuLy?: (soConLai: number) => void
  onQuayLai?: () => void
  phienDongBo?: number
}) {
  const t = useThaoTac()
  const [ds, setDs] = useState<XungDotOfflineItem[]>([])
  const [ghiChu, setGhiChu] = useState<Record<string, string>>({})
  const [loiTai, setLoiTai] = useState<string | null>(null)
  const [dangTai, setDangTai] = useState(false)
  const [dangXuLyId, setDangXuLyId] = useState<string | null>(null)
  const onDaXuLyRef = useRef(onDaXuLy)
  onDaXuLyRef.current = onDaXuLy

  const taiLai = useCallback(async () => {
    if (!coSo.chon) return
    setDangTai(true)
    setLoiTai(null)
    try {
      const kq = await goi<XungDotOfflineItem[]>(`/counter/conflicts?campus_id=${coSo.chon}`)
      setDs(kq)
      onDaXuLyRef.current?.(kq.length)
    } catch (e) {
      setLoiTai(thongDiepLoi(e))
    } finally {
      setDangTai(false)
    }
  }, [coSo.chon])

  useEffect(() => {
    taiLai()
  }, [taiLai, phienDongBo])

  async function danhDauDaXuLy(item: XungDotOfflineItem) {
    const resolution = (ghiChu[item.id] ?? '').trim()
    if (!resolution) return
    setDangXuLyId(item.id)
    try {
      const kq = await t.lam(
        () =>
          goi<XungDotOfflineItem>(`/counter/conflicts/${item.id}/resolve`, {
            method: 'POST',
            body: { resolution },
          }),
        () => `Đã đánh dấu xử lý xung đột cho mã vạch ${item.payload.barcode ?? item.client_txn_id}`,
      )
      if (kq) {
        setGhiChu((cu) => {
          const moi = { ...cu }
          delete moi[item.id]
          return moi
        })
        await taiLai()
      }
    } finally {
      setDangXuLyId(null)
    }
  }

  return (
    <section className="tv-man">
      <div className="tieu-de">
        <h2>Giao dịch offline bị xung đột</h2>
        <div className="tv-nhom-nut">
          <ChonCoSo coSo={coSo} />
          <button type="button" className="phu" onClick={taiLai} disabled={dangTai}>
            {dangTai ? 'Đang tải…' : 'Tải lại'}
          </button>
          {onQuayLai && (
            <button type="button" className="phu" onClick={onQuayLai}>
              Quay lại quầy
            </button>
          )}
        </div>
      </div>

      <p className="phu">
        Các giao dịch lưu tạm khi mất mạng nhưng gặp xung đột dữ liệu lúc đồng bộ về máy chủ. Thủ thư kiểm tra/cập
        nhật lại thực tế tại quầy (nếu cần), rồi nhập ghi chú và đánh dấu đã xử lý.
      </p>

      {loiTai && (
        <p role="alert" className="loi">
          {loiTai}
        </p>
      )}
      <ThongBao t={t} />

      <Bang aria-label="Giao dịch xung đột">
        <thead>
          <tr>
            <th>Thời điểm</th>
            <th>Loại</th>
            <th>Bạn đọc</th>
            <th>Mã vạch</th>
            <th>Lý do xung đột</th>
            <th>Mã giao dịch</th>
            <th>Hướng xử lý</th>
          </tr>
        </thead>
        <tbody>
          {ds.map((item) => {
            const loai = item.payload.type
            const note = ghiChu[item.id] ?? ''
            return (
              <tr key={item.id}>
                <td>
                  <div>{ngayGio(item.payload.occurred_at) || '—'}</div>
                  <div className="nho phu">Gửi lên: {ngayGio(item.created_at)}</div>
                </td>
                <td>
                  <Nhan loai={loai === 'BORROW' ? 'cho' : 'thuong'}>
                    {loai === 'BORROW' ? 'Mượn sách' : loai === 'RETURN' ? 'Trả sách' : (loai ?? '—')}
                  </Nhan>
                </td>
                <td>{item.payload.reader ?? '—'}</td>
                <td>{item.payload.barcode ?? '—'}</td>
                <td>
                  <div>{LY_DO_XUNG_DOT[item.reason] ?? item.reason}</div>
                  <div className="nho phu">{item.reason}</div>
                </td>
                <td>
                  <code className="nho tv-uuid" title={item.client_txn_id}>
                    {item.client_txn_id}
                  </code>
                </td>
                <td>
                  <form
                    className="gon tv-form-gon-rong"
                    onSubmit={(e) => {
                      e.preventDefault()
                      danhDauDaXuLy(item)
                    }}
                  >
                    <input
                      aria-label={`Ghi chú xử lý ${item.payload.barcode ?? item.client_txn_id}`}
                      placeholder="Nhập hướng đã xử lý"
                      value={note}
                      onChange={(e) => setGhiChu((cu) => ({ ...cu, [item.id]: e.target.value }))}
                      maxLength={1000}
                      required
                    />
                    <button type="submit" disabled={dangXuLyId === item.id || note.trim().length === 0}>
                      {dangXuLyId === item.id ? 'Đang lưu…' : 'Đánh dấu đã xử lý'}
                    </button>
                  </form>
                </td>
              </tr>
            )
          })}
          {ds.length === 0 && !dangTai && (
            <tr>
              <td colSpan={7} className="phu">
                Không có giao dịch xung đột nào chờ xử lý tại cơ sở này.
              </td>
            </tr>
          )}
        </tbody>
      </Bang>
    </section>
  )
}
