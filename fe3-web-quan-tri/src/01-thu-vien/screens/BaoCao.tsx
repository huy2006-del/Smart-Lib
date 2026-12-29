import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ngay, ngayIso, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'
import { type DuLieuBaoCaoCsv, NutXuatCsvBaoCao } from '../components/NutXuatCsvBaoCao'
import '../components/thu-vien.css'

type BaoCaoTv = DuLieuBaoCaoCsv

/** Báo cáo thư viện theo khoảng ngày (BRD 11, phần BE 1). Doanh thu in ấn và đối soát tiền thuộc BE 2. */
export function BaoCao({ laQuanTri }: { laQuanTri: boolean }) {
  const coSo = useCoSo()
  const t = useThaoTac()
  const homNay = new Date()
  const [tu, setTu] = useState(ngayIso(new Date(homNay.getFullYear(), homNay.getMonth(), 1)))
  const [den, setDen] = useState(ngayIso(homNay))
  const [cs, setCs] = useState<string>('')
  const [bc, setBc] = useState<BaoCaoTv | null>(null)

  // Thủ thư chỉ xem cơ sở mình, quản trị xem được toàn hệ thống (để trống cơ sở)
  const campus = laQuanTri ? cs : cs || coSo.chon

  const taiLai = useCallback(async () => {
    if (!laQuanTri && !campus) return
    const q = `from=${tu}&to=${den}${campus ? `&campus_id=${campus}` : ''}`
    const r = await t.lam(() => goi<BaoCaoTv>(`/admin/reports/library?${q}`))
    if (r) setBc(r)
  }, [tu, den, campus, laQuanTri, t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  const tenCoSo = campus ? coSo.ten(campus) : 'Toàn hệ thống'

  return (
    <section className="tv-man">
      <div className="tieu-de">
        <h2>Báo cáo thư viện</h2>
        <NutXuatCsvBaoCao bc={bc} tenCoSo={tenCoSo} tu={tu} den={den} />
      </div>
      <div className="tv-bao-cao-loc">
        <label>
          Cơ sở
          <select aria-label="Cơ sở báo cáo" value={campus} onChange={(e) => setCs(e.target.value)}>
            {laQuanTri && <option value="">Toàn hệ thống</option>}
            {coSo.ds.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Từ ngày <input type="date" value={tu} onChange={(e) => setTu(e.target.value)} />
        </label>
        <label>
          Đến ngày <input type="date" value={den} onChange={(e) => setDen(e.target.value)} />
        </label>
      </div>
      <ThongBao t={t} />

      {bc && (
        <>
          <Bang aria-label="Tổng hợp" className="tong-hop tv-tong-hop">
            <tbody>
              <tr>
                <th>Lượt mượn</th>
                <td className="so" data-testid="so-luot-muon">
                  {bc.loans}
                </td>
                <th>Lượt trả</th>
                <td className="so">{bc.returns}</td>
              </tr>
              <tr>
                <th>Mượn qua app</th>
                <td className="so">
                  {bc.app_loans} ({bc.app_loan_rate_pct}%)
                </td>
                <th>Đang quá hạn</th>
                <td className="so">{bc.overdue_now}</td>
              </tr>
              <tr>
                <th>Phạt chưa thu</th>
                <td className="so">{tien(Number(bc.fines.unpaid))}</td>
                <th>Phạt đã thu / đã miễn</th>
                <td className="so">
                  {tien(Number(bc.fines.paid))} / {tien(Number(bc.fines.waived))}
                </td>
              </tr>
            </tbody>
          </Bang>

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
