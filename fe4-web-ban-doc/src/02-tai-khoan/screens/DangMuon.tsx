import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { BaoKetQua, conMayNgay, type KetQua, loiThanhChu, ngay, ngayCua, Nhan, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { giaHan, layCoSo, layDangMuon, type LuotMuon } from '../services/tai-khoan'

function NhanHan({ m }: { m: LuotMuon }) {
  const n = conMayNgay(m.due_date)
  if (n < 0) return <Nhan loai="danger">Quá hạn {-n} ngày</Nhan>
  if (n === 0) return <Nhan loai="warning">Hạn hôm nay</Nhan>
  return <Nhan loai={n <= 3 ? 'warning' : 'success'}>Còn {n} ngày</Nhan>
}

/** Lý do biết trước ngay trên máy. Có người đặt trước thì chỉ BE 1 biết, báo sau khi bấm. */
const lyDoKhongGiaHan = (m: LuotMuon) =>
  conMayNgay(m.due_date) < 0
    ? 'Đã quá hạn, vui lòng trả sách'
    : m.renew_count >= m.max_renewals
      ? 'Đã hết lượt gia hạn'
      : null

/** UC-07, AD-07: sách đang mượn và gia hạn. */
export function DangMuon() {
  const ds = useTai(layDangMuon)
  const coSo = useTai(layCoSo)
  const [kq, setKq] = useState<Record<string, KetQua>>({})
  const [dangGui, setDangGui] = useState<string | null>(null)

  async function giaHanSach(m: LuotMuon) {
    setDangGui(m.id)
    let r: KetQua
    try {
      const moi = await giaHan(m.id)
      r = { ok: true, chu: `Đã gia hạn. Hạn trả mới: ${ngay(moi.due_date)}.` }
    } catch (e) {
      r = { ok: false, chu: `${loiThanhChu(e)}. Hạn trả vẫn là ${ngay(m.due_date)}.` }
    }
    await ds.taiLai()
    setKq((k) => ({ ...k, [m.id]: r }))
    setDangGui(null)
  }

  return (
    <section>
      <h1>Sách đang mượn</h1>
      {!ds.data || ds.loi ? (
        <TrangThaiTai loi={ds.loi} taiLai={ds.taiLai} />
      ) : ds.data.length === 0 ? (
        <div className="trong">
          <BookOpen aria-hidden="true" size={38} />
          <h2>Bạn chưa mượn sách</h2>
          <p className="muted">Đến thư viện và quét mã vạch bằng ứng dụng để mượn sách.</p>
          <a className="btn btn-primary btn-sm" href="#/tai-khoan/dat-truoc">Tìm sách để đặt trước</a>
        </div>
      ) : (
        <ul className="ds">
          {ds.data.map((m) => {
            const lyDo = lyDoKhongGiaHan(m)
            return (
              <li key={m.id} className="card dong" data-testid="luot-muon">
                <div className="dong-chinh">
                  <h2 className="book-title">{m.title_name}</h2>
                  <p className="sm muted">
                    {[m.authors, coSo.data?.find((c) => c.id === m.campus_id)?.name, `Mượn ${ngayCua(m.borrowed_at)}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="dong-han">
                  <NhanHan m={m} />
                  <span className="sm num">Hạn trả {ngay(m.due_date)}</span>
                </div>
                <div className="dong-nut">
                  {lyDo ? (
                    <span className="sm muted">{lyDo}</span>
                  ) : (
                    <>
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={dangGui !== null}
                        aria-label={`Gia hạn ${m.title_name}`}
                        onClick={() => void giaHanSach(m)}
                      >
                        {dangGui === m.id ? 'Đang gia hạn…' : 'Gia hạn'}
                      </button>
                      <span className="xs muted">Còn {m.max_renewals - m.renew_count} lượt</span>
                    </>
                  )}
                </div>
                <BaoKetQua kq={kq[m.id]} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
