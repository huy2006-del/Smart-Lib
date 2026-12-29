import { Bang } from '../../chung/Bang'
import { Fragment, useState } from 'react'
import { goi } from '../../chung/api'
import { Nhan, ThongBao, tien, useThaoTac } from '../../chung/dung-chung'
import '../components/thu-vien.css'
import { NHOM } from './ChinhSachMuon'
import type { BanDoc as BanDocDong } from './QuayMuonTra'

const LOAI_THE: Record<string, string> = { BARCODE: 'Mã vạch', MAGNETIC: 'Thẻ từ', NFC: 'NFC' }

/** UC-38 Bạn đọc: tra cứu, khóa / mở khóa thủ công (ghi lý do vào nhật ký), gắn thẻ thư viện. */
export function BanDoc() {
  const t = useThaoTac()
  const [q, setQ] = useState('')
  const [ds, setDs] = useState<BanDocDong[] | null>(null)
  const [mo, setMo] = useState<string | null>(null)
  const [lyDo, setLyDo] = useState('')
  const [the, setThe] = useState({ card_type: 'BARCODE', card_value: '' })

  async function tim() {
    const r = await t.lam(() => goi<BanDocDong[]>(`/admin/readers?q=${encodeURIComponent(q.trim())}`))
    if (r) setDs(r)
  }

  return (
    <section className="tv-man">
      <h2>Bạn đọc</h2>
      <form
        className="hang"
        onSubmit={(e) => {
          e.preventDefault()
          tim()
        }}
      >
        <input
          aria-label="Tìm bạn đọc"
          placeholder="Mã số SV, mã thẻ, tên hoặc email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="submit">Tìm</button>
      </form>
      <ThongBao t={t} />

      {ds && (
        <Bang aria-label="Bạn đọc">
          <thead>
            <tr>
              <th>Họ tên</th>
              <th>Mã số</th>
              <th>Email</th>
              <th>Nhóm</th>
              <th className="so">Đang mượn</th>
              <th className="so">Nợ phạt</th>
              <th>Trạng thái</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ds.map((b) => (
              <Fragment key={b.id}>
                <tr>
                  <td>{b.full_name}</td>
                  <td>{b.student_code}</td>
                  <td>{b.email}</td>
                  <td>{NHOM[b.user_group] ?? b.user_group}</td>
                  <td className="so">{b.open_loans}</td>
                  <td className="so">{tien(Number(b.unpaid_fines))}</td>
                  <td>
                    {b.status === 'ACTIVE' ? <Nhan loai="tot">Hoạt động</Nhan> : <Nhan loai="xau">Đã khóa</Nhan>}
                  </td>
                  <td>
                    <button className="phu" onClick={() => setMo(mo === b.id ? null : b.id)}>
                      Thao tác
                    </button>
                  </td>
                </tr>
                {mo === b.id && (
                  <tr>
                    <td colSpan={8}>
                      <div className="tv-thao-tac-mo">
                        <form
                          className="hang"
                          onSubmit={async (e) => {
                            e.preventDefault()
                            const khoa = b.status === 'ACTIVE'
                            const r = await t.lam(
                              () =>
                                goi(`/admin/readers/${b.id}/${khoa ? 'lock' : 'unlock'}`, {
                                  method: 'POST',
                                  body: { reason: lyDo },
                                }),
                              () => `Đã ${khoa ? 'khóa' : 'mở khóa'} ${b.full_name}`,
                            )
                            if (r) {
                              setLyDo('')
                              await tim()
                            }
                          }}
                        >
                          <input
                            aria-label="Lý do khóa / mở khóa"
                            placeholder="Lý do (ghi vào nhật ký)"
                            value={lyDo}
                            onChange={(e) => setLyDo(e.target.value)}
                            minLength={3}
                            required
                          />
                          <button type="submit">{b.status === 'ACTIVE' ? 'Khóa bạn đọc' : 'Mở khóa bạn đọc'}</button>
                        </form>
                        <form
                          className="hang"
                          style={{ marginBottom: 0 }}
                          onSubmit={async (e) => {
                            e.preventDefault()
                            const r = await t.lam(
                              () => goi(`/admin/readers/${b.id}/cards`, { method: 'POST', body: the }),
                              () => `Đã gắn ${LOAI_THE[the.card_type]} ${the.card_value} cho ${b.full_name}`,
                            )
                            if (r) setThe({ ...the, card_value: '' })
                          }}
                        >
                          <select
                            aria-label="Loại thẻ"
                            value={the.card_type}
                            onChange={(e) => setThe({ ...the, card_type: e.target.value })}
                          >
                            {Object.entries(LOAI_THE).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                          <input
                            aria-label="Mã thẻ"
                            placeholder="Quét thẻ"
                            value={the.card_value}
                            onChange={(e) => setThe({ ...the, card_value: e.target.value })}
                            required
                          />
                          <button type="submit">Gắn thẻ</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </Bang>
      )}
    </section>
  )
}
