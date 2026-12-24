import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi, LoiApi } from '../../chung/api'

interface CoSo {
  id: string
  code: string
  name: string
}

interface DotSuCo {
  id: string
  scope: 'ALL' | 'CAMPUS'
  campus_id: string | null
  reason: string
  per_user_sheet_limit: number
  started_at: string
  auto_end_at: string
  ended_at: string | null
  sheets_used: number
}
interface BaoCaoSuCo {
  incident: Omit<DotSuCo, 'sheets_used'>
  totals: {
    prints: number
    sheets: number
    users: number
    original_value: number | string
  }
  by_user: {
    user_id: string | null
    student_code: string | null
    sheets_used: number
    original_value: number | string
  }[]
}
/** UC-45 Bật/tắt chế độ in miễn phí khi sự cố. Chỉ quản trị bật/tắt; tự tắt sau 1 giờ (đã chốt). */
export function CheDoSuCo({ laQuanTri }: { laQuanTri: boolean }) {
  const [coSo, setCoSo] = useState<CoSo[]>([])
  const [chon, setChon] = useState('')
  const [lyDo, setLyDo] = useState('Mất kết nối cổng thanh toán')
  const [ds, setDs] = useState<DotSuCo[]>([])
  const [loi, setLoi] = useState<string | null>(null)
  const [baoCao, setBaoCao] = useState<BaoCaoSuCo | null>(null)
  const [dangTaiBaoCao, setDangTaiBaoCao] = useState(false)

  async function xemBaoCao(id: string) {
    setLoi(null)
    setBaoCao(null)
    setDangTaiBaoCao(true)

    try {
      const r = await goi<BaoCaoSuCo>(`/admin/incidents/${id}/report`)
      setBaoCao(r)
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
    } finally {
      setDangTaiBaoCao(false)
    }
  }
  const taiLai = useCallback(async () => {
    try {
      setDs(await goi<DotSuCo[]>('/admin/incidents'))
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    goi<CoSo[]>('/campuses').then((c) => {
      setCoSo(c)
      setChon((x) => x || c[0]?.id || '')
    })
    taiLai()
  }, [taiLai])

  async function lam(fn: () => Promise<unknown>) {
    setLoi(null)
    try {
      await fn()
      await taiLai()
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
    }
  }

  const dangBat = ds.filter((d) => !d.ended_at && new Date(d.auto_end_at) > new Date())
  const tenCoSo = (id: string | null) => (id ? (coSo.find((c) => c.id === id)?.name ?? id) : 'Toàn hệ thống')

  return (
    <section>
      <h2>Chế độ in miễn phí khi sự cố</h2>
      {dangBat.length > 0 ? (
        dangBat.map((d) => (
          <div key={d.id} className="bang-bao" role="status">
            <strong>Đang bật</strong> tại {tenCoSo(d.campus_id)} · {d.reason} · tối đa {d.per_user_sheet_limit} tờ/người · tự tắt
            lúc {new Date(d.auto_end_at).toLocaleTimeString('vi-VN')}
            {laQuanTri && (
              <button className="phu" onClick={() => lam(() => goi(`/admin/incidents/${d.id}/end`, { method: 'POST' }))}>
                Tắt chế độ sự cố
              </button>
            )}
          </div>
        ))
      ) : (
        <p className="phu">Không có đợt sự cố nào đang bật.</p>
      )}

      {laQuanTri && dangBat.length === 0 && (
        <form
          className="hang"
          onSubmit={(e) => {
            e.preventDefault()
            lam(() => goi('/admin/incidents', { method: 'POST', body: { scope: 'CAMPUS', campus_id: chon, reason: lyDo } }))
          }}
        >
          <select aria-label="Cơ sở" value={chon} onChange={(e) => setChon(e.target.value)}>
            {coSo.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input aria-label="Lý do" value={lyDo} onChange={(e) => setLyDo(e.target.value)} minLength={3} required />
          <button type="submit">Bật chế độ sự cố</button>
        </form>
      )}
      {loi && <p role="alert" className="loi">{loi}</p>}

      <h3>Lịch sử</h3>
      <Bang>
        <thead>
          <tr>
            <th>Bắt đầu</th>
            <th>Phạm vi</th>
            <th>Lý do</th>
            <th className="so">Tờ đã in</th>
            <th>Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {ds.map((d) => (
            <tr key={d.id}>
              <td>{new Date(d.started_at).toLocaleString('vi-VN')}</td>
              <td>{tenCoSo(d.campus_id)}</td>
              <td>{d.reason}</td>
              <td className="so">{d.sheets_used}</td>
              <td>
  <button
    className="phu"
    disabled={dangTaiBaoCao}
    onClick={() => xemBaoCao(d.id)}
  >
    Xem báo cáo
  </button>
</td>
            </tr>
          ))}
        </tbody>
      </Bang>
      {dangTaiBaoCao && (
  <p role="status">Đang tải báo cáo...</p>
)}

{baoCao && (
  <div className="o">
    <div className="tieu-de">
      <h3>Báo cáo chi tiết sự cố</h3>
      <button className="phu" onClick={() => setBaoCao(null)}>
        Đóng báo cáo
      </button>
    </div>

    <p><strong>Lý do:</strong> {baoCao.incident.reason}</p>
    <p><strong>Phạm vi:</strong> {tenCoSo(baoCao.incident.campus_id)}</p>
    <p>
      <strong>Bắt đầu:</strong>{' '}
      {new Date(baoCao.incident.started_at).toLocaleString('vi-VN')}
    </p>

    <div className="hai-cot">
      <div className="o">
        <p>Lượt in</p>
        <h2>{baoCao.totals.prints}</h2>
      </div>

      <div className="o">
        <p>Tổng số tờ</p>
        <h2>{baoCao.totals.sheets}</h2>
      </div>

      <div className="o">
        <p>Bạn đọc sử dụng</p>
        <h2>{baoCao.totals.users}</h2>
      </div>

      <div className="o">
        <p>Giá trị thất thu</p>
        <h2>
          {Number(baoCao.totals.original_value).toLocaleString('vi-VN')} đ
        </h2>
      </div>
    </div>

    <h3>Chi tiết theo bạn đọc</h3>

    <Bang aria-label="Chi tiết in theo bạn đọc">
      <thead>
        <tr>
          <th>Mã sinh viên</th>
          <th className="so">Số tờ đã in</th>
          <th className="so">Giá trị gốc</th>
        </tr>
      </thead>
      <tbody>
        {baoCao.by_user.map((u, i) => (
          <tr key={u.user_id ?? i}>
            <td>{u.student_code ?? 'Không có mã SV'}</td>
            <td className="so">{u.sheets_used}</td>
            <td className="so">
              {Number(u.original_value).toLocaleString('vi-VN')} đ
            </td>
          </tr>
        ))}
        {baoCao.by_user.length === 0 && (
          <tr>
            <td colSpan={3}>Chưa có lượt in trong đợt sự cố này.</td>
          </tr>
        )}
      </tbody>
    </Bang>
  </div>
)}
    </section>
  )
}
