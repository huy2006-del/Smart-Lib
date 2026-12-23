import { useState } from 'react'
import { BaoKetQua, HopThoai, Ic, type KetQua, loiThanhChu, ngayCua, ngayGio, Nhan, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { type DatTruoc, type DauSach, huyDatTruoc, layCoSo, layDatTruoc, timSach } from '../services/tai-khoan'

const DA_XONG: Partial<Record<DatTruoc['status'], string>> = {
  FULFILLED: 'Đã nhận sách',
  EXPIRED: 'Hết hạn giữ sách',
  CANCELLED: 'Đã hủy',
}

/** Tìm nhanh đầu sách để đặt. Trang tra cứu đầy đủ là phần của Người 3. */
function TimDeDat() {
  const [q, setQ] = useState('')
  const [ds, setDs] = useState<DauSach[] | null>(null)
  const [loi, setLoi] = useState<string | null>(null)

  async function tim() {
    setLoi(null)
    try {
      setDs((await timSach(q.trim())).items)
    } catch (e) {
      setDs(null)
      setLoi(loiThanhChu(e))
    }
  }

  return (
    <div className="tim-dat">
      <form role="search" onSubmit={(e) => (e.preventDefault(), void tim())}>
        <label className="searchbar">
          <Ic ten="tim" />
          <input aria-label="Tìm sách để đặt trước" placeholder="Tìm sách để đặt trước" value={q} onChange={(e) => setQ(e.target.value)} required />
        </label>
        <button className="btn btn-secondary">Tìm</button>
      </form>
      <BaoKetQua kq={loi ? { ok: false, chu: loi } : null} />
      {ds?.length === 0 && <p className="muted">Không tìm thấy sách phù hợp.</p>}
      {!!ds?.length && (
        <ul className="ds-tim card">
          {ds.map((s) => (
            <li key={s.id}>
              <a href={`#/dat-truoc/${s.id}`}>
                <span className="grow">
                  <span className="book-title">{s.name}</span>
                  {s.authors && <span className="sm muted"> · {s.authors}</span>}
                </span>
                {s.available_copies > 0 ? <Nhan loai="success">Còn {s.available_copies}</Nhan> : <Nhan loai="neutral">Hết bản</Nhan>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** UC-08, AD-08: các lượt đặt trước, vị trí hàng chờ, hạn nhận sách, hủy. */
export function DatTruocCuaToi() {
  const ds = useTai(layDatTruoc)
  const coSo = useTai(layCoSo)
  const [huy, setHuy] = useState<DatTruoc | null>(null)
  const [kq, setKq] = useState<KetQua | null>(null)
  const [dangGui, setDangGui] = useState(false)
  const tenCoSo = (id: string) => coSo.data?.find((c) => c.id === id)?.name

  async function xacNhanHuy(r: DatTruoc) {
    setDangGui(true)
    try {
      await huyDatTruoc(r.id)
      setKq({ ok: true, chu: `Đã hủy đặt trước “${r.title_name}”.` })
    } catch (e) {
      setKq({ ok: false, chu: `Không hủy được: ${loiThanhChu(e)}.` })
    }
    await ds.taiLai()
    setDangGui(false)
    setHuy(null)
  }

  const dangMo = ds.data?.filter((r) => !DA_XONG[r.status]) ?? []
  const daXong = ds.data?.filter((r) => DA_XONG[r.status]) ?? []

  return (
    <section>
      <h1>Đặt trước</h1>
      <TimDeDat />
      <BaoKetQua kq={kq} />
      {!ds.data || ds.loi ? (
        <TrangThaiTai loi={ds.loi} taiLai={ds.taiLai} />
      ) : (
        <>
          {dangMo.length === 0 && <p className="muted trong">Bạn chưa đặt trước cuốn nào.</p>}
          <ul className="ds">
            {dangMo.map((r) => (
              <li key={r.id} className="card dong" data-testid="dat-truoc">
                <div className="dong-chinh">
                  <h2 className="book-title">{r.title_name}</h2>
                  <p className="sm muted">
                    {[tenCoSo(r.pickup_campus_id), `Đặt ${ngayCua(r.created_at)}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="dong-han">
                  {r.status === 'READY' ? (
                    <>
                      <Nhan loai="success">Đã có sách</Nhan>
                      {r.hold_until && <span className="sm">Nhận trước {ngayGio(r.hold_until)}</span>}
                    </>
                  ) : (
                    <>
                      <Nhan loai="info">Đang chờ</Nhan>
                      <span className="sm">Thứ {r.queue_position} trong hàng chờ</span>
                    </>
                  )}
                </div>
                <div className="dong-nut">
                  <button className="btn btn-sm btn-secondary" aria-label={`Hủy đặt trước ${r.title_name}`} onClick={() => setHuy(r)}>
                    Hủy
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {daXong.length > 0 && (
            <>
              <h2 className="muc-phu">Đã kết thúc</h2>
              <ul className="card ds-gon">
                {daXong.map((r) => (
                  <li key={r.id}>
                    <span className="book-title grow">{r.title_name}</span>
                    <span className="sm muted">
                      {DA_XONG[r.status]} · đặt {ngayCua(r.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {huy && (
        <HopThoai tieuDe="Hủy đặt trước?" onDong={() => setHuy(null)}>
          <p>
            Bạn sẽ mất {huy.status === 'READY' ? 'bản sách đang giữ' : `vị trí thứ ${huy.queue_position} trong hàng chờ`} của “{huy.title_name}”.
          </p>
          <div className="nut-hang">
            <button className="btn btn-danger" disabled={dangGui} onClick={() => void xacNhanHuy(huy)}>
              Hủy đặt trước
            </button>
            <button className="btn btn-secondary" onClick={() => setHuy(null)}>
              Giữ lại
            </button>
          </div>
        </HopThoai>
      )}
    </section>
  )
}
