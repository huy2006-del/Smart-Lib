import { ngayGio, Nhan, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { layLenhIn, TRANG_THAI } from '../services/lenh-in'

/** UC-16: các lệnh in của tôi, bấm để mở chi tiết. */
export function DanhSachLenh() {
  const ds = useTai(layLenhIn)
  return (
    <section>
      <h1>Lệnh in của tôi</h1>
      {!ds.data || ds.loi ? (
        <TrangThaiTai loi={ds.loi} taiLai={ds.taiLai} />
      ) : ds.data.length === 0 ? (
        <p className="muted trong">Bạn chưa có lệnh in nào.</p>
      ) : (
        <ul className="ntl-lenh">
          {ds.data.map((l) => {
            const t = TRANG_THAI[l.status]
            return (
              <li key={l.id}>
                <a className="card" href={`#/lenh-in/${l.id}`}>
                  <span className="grow">
                    <strong>{l.original_name ?? l.code}</strong>
                    <span className="sm muted">
                      {l.code} · {ngayGio(l.created_at)} · {l.sheets_planned} tờ
                    </span>
                  </span>
                  <Nhan loai={t?.loai ?? 'neutral'}>{t?.ten ?? l.status}</Nhan>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
