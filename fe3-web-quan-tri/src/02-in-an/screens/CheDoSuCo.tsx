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

/** UC-45 Bật/tắt chế độ in miễn phí khi sự cố. Chỉ quản trị bật/tắt; tự tắt sau 1 giờ (đã chốt). */
export function CheDoSuCo({ laQuanTri }: { laQuanTri: boolean }) {
  const [coSo, setCoSo] = useState<CoSo[]>([])
  const [chon, setChon] = useState('')
  const [lyDo, setLyDo] = useState('Mất kết nối cổng thanh toán')
  const [ds, setDs] = useState<DotSuCo[]>([])
  const [loi, setLoi] = useState<string | null>(null)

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
          </tr>
        </thead>
        <tbody>
          {ds.map((d) => (
            <tr key={d.id}>
              <td>{new Date(d.started_at).toLocaleString('vi-VN')}</td>
              <td>{tenCoSo(d.campus_id)}</td>
              <td>{d.reason}</td>
              <td className="so">{d.sheets_used}</td>
            </tr>
          ))}
        </tbody>
      </Bang>
    </section>
  )
}
