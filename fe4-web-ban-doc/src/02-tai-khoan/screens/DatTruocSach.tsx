import { useState } from 'react'
import { LoiApi } from '../../chung/api'
import { BaoKetQua, type KetQua, loiThanhChu, ngay, Nhan, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { datTruoc, type HoSo, laySach } from '../services/tai-khoan'

function lyDoTuChoi(e: unknown) {
  if (e instanceof LoiApi && e.code === 'CONFLICT') return 'Bạn đã có một lượt đặt trước đang mở cho sách này'
  if (e instanceof LoiApi && e.code === 'MANAGED_BY_ILS')
    return 'Trường quản lý đặt trước trên phần mềm thư viện. Vui lòng đặt tại đó hoặc hỏi thủ thư'
  return loiThanhChu(e)
}

/** UC-08, AD-08: yêu cầu đặt trước một đầu sách, chọn cơ sở nhận. Mở từ #/dat-truoc/<id đầu sách>. */
export function DatTruocSach({ id, hoSo }: { id: string; hoSo: HoSo }) {
  const sach = useTai(() => laySach(id))
  const [chon, setChon] = useState<string | null>(null)
  const [kq, setKq] = useState<KetQua | null>(null)
  const [dangGui, setDangGui] = useState(false)

  if (!sach.data)
    return (
      <section>
        <h1>Đặt trước</h1>
        <TrangThaiTai loi={sach.loi} taiLai={sach.taiLai} />
      </section>
    )

  const s = sach.data
  const datDuoc = s.availability.filter((c) => c.total > 0 && c.available === 0)
  const coSo = datDuoc.find((c) => c.campus_id === chon) ?? datDuoc[0]
  // BE 1 chưa kiểm các điều kiện này khi đặt trước; chặn ở đây để bạn đọc không chờ cuốn mà rồi không mượn được
  const chan = hoSo.consent_required
    ? 'Bạn cần đồng ý xử lý dữ liệu trước khi đặt trước.'
    : hoSo.user.status !== 'ACTIVE'
      ? 'Tài khoản đang không được mượn nên không đặt trước được.'
      : s.material_type !== 'BOOK'
        ? 'Tài liệu này chỉ đọc tại chỗ, không cần đặt trước.'
        : datDuoc.length === 0
          ? s.availability.some((c) => c.available > 0)
            ? 'Sách đang có sẵn, bạn có thể đến mượn ngay.'
            : 'Hiện không cơ sở nào có sách này để đặt trước.'
          : null

  async function dat() {
    setDangGui(true)
    setKq(null)
    let r: KetQua
    try {
      const d = await datTruoc(s.id, coSo.campus_id)
      r = { ok: true, chu: `Đã đặt trước tại ${coSo.name}. Bạn đứng thứ ${d.queue_position} trong hàng chờ.` }
    } catch (e) {
      r = { ok: false, chu: `Không đặt trước được: ${lyDoTuChoi(e)}.` }
    }
    await sach.taiLai()
    setKq(r)
    setDangGui(false)
  }

  return (
    <section>
      <p className="crumb">
        <a href="#/tai-khoan/dat-truoc">Đặt trước của tôi</a>
      </p>
      <h1 className="book-title">{s.name}</h1>
      {s.authors && <p className="muted">{s.authors}</p>}

      <form onSubmit={(e) => (e.preventDefault(), void dat())}>
        <fieldset className="card chon-co-so">
          <legend className="label">Cơ sở nhận sách</legend>
          {s.availability.length === 0 && <p className="muted">Chưa có bản sách nào.</p>}
          {s.availability.map((c) => {
            const duoc = datDuoc.includes(c)
            return (
              <label key={c.campus_id} className={duoc ? undefined : 'tat'}>
                <input
                  type="radio"
                  name="co-so"
                  disabled={!duoc || !!chan || kq?.ok}
                  checked={duoc && c === coSo}
                  onChange={() => setChon(c.campus_id)}
                />
                <span className="grow">{c.name}</span>
                {c.available > 0 ? (
                  <Nhan loai="success">
                    Còn {c.available}/{c.total}
                  </Nhan>
                ) : (
                  <span className="sm muted">{c.earliest_due ? `Hạn trả sớm nhất ${ngay(c.earliest_due)}` : 'Hết bản'}</span>
                )}
              </label>
            )
          })}
        </fieldset>
        {chan ? (
          <p className="ghi-chu">{chan}</p>
        ) : (
          !kq?.ok && (
            <>
              <p className="ghi-chu">Khi có sách, thư viện báo và giữ cho bạn 3 ngày.</p>
              <button className="btn btn-primary" disabled={dangGui}>
                {dangGui ? 'Đang đặt…' : 'Đặt trước'}
              </button>
            </>
          )
        )}
      </form>
      <BaoKetQua kq={kq} />
      {kq?.ok && (
        <a className="btn btn-secondary" href="#/tai-khoan/dat-truoc">
          Xem đặt trước của tôi
        </a>
      )}
    </section>
  )
}
