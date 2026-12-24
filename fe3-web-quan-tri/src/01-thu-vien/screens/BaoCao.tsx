import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ngay, ngayIso, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'

interface BaoCaoTv {
  loans: number
  returns: number
  app_loans: number
  overdue_now: number
  app_loan_rate_pct: number
  daily: { date: string; loans: number }[]
  top_titles: { id: string; name: string; loans: number }[]
  fines: { unpaid: number; paid: number; waived: number }
}

/** Báo cáo thư viện theo khoảng ngày (BRD 11, phần BE 1). Doanh thu in ấn và đối soát tiền thuộc BE 2. */
export function BaoCao({ laQuanTri }: { laQuanTri: boolean }) {
  const coSo = useCoSo()
  const t = useThaoTac()
  const homNay = new Date()
  const [tu, setTu] = useState(ngayIso(new Date(homNay.getFullYear(), homNay.getMonth(), 1)))
  const [den, setDen] = useState(ngayIso(homNay))
  const [cs, setCs] = useState<string>('')
  const [bcDaTai, setBcDaTai] = useState<{
  data: BaoCaoTv
  tu: string
  den: string
  campus: string
} | null>(null)

// Thủ thư chỉ xem cơ sở mình, quản trị xem được toàn hệ thống
const campus = laQuanTri ? cs : cs || coSo.chon

const bc =
  bcDaTai &&
  bcDaTai.tu === tu &&
  bcDaTai.den === den &&
  bcDaTai.campus === campus
    ? bcDaTai.data
    : null

const taiLai = useCallback(async (conHieuLuc: () => boolean) => {
  setBcDaTai(null)

  if (!laQuanTri && !campus) return
  if (!tu || !den || tu > den) return

  const q = `from=${tu}&to=${den}${campus ? `&campus_id=${campus}` : ''}`
  const r = await t.lam(() =>
    goi<BaoCaoTv>(`/admin/reports/library?${q}`)
  )

  if (r && conHieuLuc()) {
    setBcDaTai({ data: r, tu, den, campus })
  }
}, [tu, den, campus, laQuanTri, t.lam])

useEffect(() => {
  let conHieuLuc = true
  void taiLai(() => conHieuLuc)

  return () => {
    conHieuLuc = false
  }
}, [taiLai])
function xuatCsv() {
  if (!bc || t.dangChay) return

  const tenCoSo = campus
    ? coSo.ds.find(c => c.id === campus)?.name ?? campus
    : 'Toàn hệ thống'

  const dong: (string | number)[][] = [
    ['Nhóm', 'Nội dung', 'Giá trị', 'Đơn vị'],

    ['Bộ lọc', 'Cơ sở', tenCoSo, ''],
    ['Bộ lọc', 'Từ ngày', tu, ''],
    ['Bộ lọc', 'Đến ngày', den, ''],

    ['Tổng hợp', 'Lượt mượn', bc.loans, 'lượt'],
    ['Tổng hợp', 'Lượt trả', bc.returns, 'lượt'],
    ['Tổng hợp', 'Mượn qua ứng dụng', bc.app_loans, 'lượt'],
    ['Tổng hợp', 'Tỷ lệ mượn qua app', bc.app_loan_rate_pct, '%'],
    ['Tổng hợp', 'Đang quá hạn', bc.overdue_now, 'lượt'],
    ['Tổng hợp', 'Phạt chưa thu', Number(bc.fines.unpaid), 'VND'],
    ['Tổng hợp', 'Phạt đã thu', Number(bc.fines.paid), 'VND'],
    ['Tổng hợp', 'Phạt đã miễn', Number(bc.fines.waived), 'VND'],

    ...bc.daily.map(d => [
      'Mượn theo ngày', d.date, d.loans, 'lượt'
    ]),

    ...bc.top_titles.map(d => [
      'Sách được mượn nhiều', d.name, d.loans, 'lượt'
    ]),
  ]

  const oCsv = (v: string | number) => {
    if (typeof v === 'number') return String(v)

    const s = /^\s*[=+\-@]|^[\t\r\n]/.test(v)
      ? "'" + v
      : v

    return `"${s.replace(/"/g, '""')}"`
  }

  const csv = '\uFEFF' + dong
  .map(d => d.map(oCsv).join(';'))
  .join('\r\n')

  const blob = new Blob([csv], {
    type: 'text/csv;charset=utf-8;',
  })

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')

  a.href = url
  a.download = `bao-cao-thu-vien_${tu}_${den}.csv`

  document.body.appendChild(a)
  a.click()
  a.remove()

  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
  return (
    <section>
      <h2>Báo cáo thư viện</h2>
      <div className="hang">
        <select aria-label="Cơ sở báo cáo" value={campus} onChange={(e) => setCs(e.target.value)}>
          {laQuanTri && <option value="">Toàn hệ thống</option>}
          {coSo.ds.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label>
          Từ ngày <input type="date" value={tu} onChange={(e) => setTu(e.target.value)} />
        </label>
        <label>
  Đến ngày <input type="date" value={den} onChange={(e) => setDen(e.target.value)} />
</label>

<button
  type="button"
  disabled={!bc || t.dangChay}
  onClick={xuatCsv}
>
  Xuất CSV
</button>

</div>
<ThongBao t={t} />

      {bc && (
        <>
          <div className="hai-cot" role="group" aria-label="Tổng hợp">
  <div className="o">
    <p>Lượt mượn</p>
    <h2 data-testid="so-luot-muon">{bc.loans}</h2>
  </div>

  <div className="o">
    <p>Lượt trả</p>
    <h2>{bc.returns}</h2>
  </div>

  <div className="o">
    <p>Mượn qua ứng dụng</p>
    <h2>{bc.app_loans}</h2>
    <span className="phu">
      Tỷ lệ: {bc.app_loan_rate_pct}%
    </span>
  </div>

  <div className="o">
    <p>Đang quá hạn</p>
    <h2>{bc.overdue_now}</h2>
  </div>

  <div className="o">
    <p>Phạt chưa thu</p>
    <h2>{tien(Number(bc.fines.unpaid))}</h2>
  </div>

  <div className="o">
    <p>Phạt đã thu</p>
    <h2>{tien(Number(bc.fines.paid))}</h2>
    <span className="phu">
      Đã miễn: {tien(Number(bc.fines.waived))}
    </span>
  </div>
</div>

          <div className="hai-cot">
            <div>
              <h3>Mượn theo ngày</h3>
              <Bang aria-label="Mượn theo ngày">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th className="so">Lượt mượn</th>
                  </tr>
                </thead>
                <tbody>
                  {bc.daily.map((d) => (
                    <tr key={d.date}>
                      <td>{ngay(d.date)}</td>
                      <td className="so">{d.loans}</td>
                    </tr>
                  ))}
                </tbody>
              </Bang>
            </div>
            <div>
              <h3>Sách được mượn nhiều</h3>
              <Bang aria-label="Sách mượn nhiều">
                <thead>
                  <tr>
                    <th>Tên sách</th>
                    <th className="so">Lượt</th>
                  </tr>
                </thead>
                <tbody>
                  {bc.top_titles.map((x) => (
                    <tr key={x.id}>
                      <td className="ten-sach">{x.name}</td>
                      <td className="so">{x.loans}</td>
                    </tr>
                  ))}
                </tbody>
              </Bang>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
