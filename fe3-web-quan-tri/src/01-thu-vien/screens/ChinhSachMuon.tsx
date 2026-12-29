import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ngay, ngayIso, ThongBao, tien, useThaoTac } from '../../chung/dung-chung'
import '../components/thu-vien.css'

interface ChinhSach {
  id: string
  user_group: 'STUDENT' | 'LECTURER' | 'STAFF'
  material_type: 'BOOK' | 'THESIS' | 'RARE'
  max_items: number
  loan_days: number
  max_renewals: number
  renew_days: number
  fine_per_day: number
  effective_from: string
  effective_to: string | null
}

export const NHOM: Record<string, string> = { STUDENT: 'Sinh viên', LECTURER: 'Giảng viên', STAFF: 'Cán bộ' }
const LOAI: Record<string, string> = { BOOK: 'Sách', THESIS: 'Luận văn', RARE: 'Sách quý' }

const MAC_DINH = {
  user_group: 'STUDENT',
  material_type: 'BOOK',
  max_items: '5',
  loan_days: '14',
  max_renewals: '1',
  renew_days: '7',
  fine_per_day: '1000',
  effective_from: ngayIso(new Date()),
}

/** UC-41 Chính sách mượn theo nhóm bạn đọc và loại tài liệu. Thủ thư xem; quản trị thêm và kết thúc.
 * Không sửa chính sách cũ: muốn đổi thì kết thúc chính sách đang chạy rồi thêm chính sách mới (không chồng ngày). */
export function ChinhSachMuon({ laQuanTri }: { laQuanTri: boolean }) {
  const t = useThaoTac()
  const [conHieuLuc, setConHieuLuc] = useState(true)
  const [ds, setDs] = useState<ChinhSach[]>([])
  const [moi, setMoi] = useState<typeof MAC_DINH | null>(null)
  const [ngayKetThuc, setNgayKetThuc] = useState(ngayIso(new Date()))

  const taiLai = useCallback(async () => {
    const r = await t.lam(() => goi<ChinhSach[]>(`/admin/loan-policies?active=${conHieuLuc}`))
    if (r) setDs(r)
  }, [conHieuLuc, t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  return (
    <section className="tv-man">
      <div className="tieu-de">
        <h2>Chính sách mượn</h2>
        {laQuanTri && (
          <button className="phu" onClick={() => setMoi(moi ? null : { ...MAC_DINH })}>
            Thêm chính sách
          </button>
        )}
      </div>
      <label className="hang">
        <input type="checkbox" checked={conHieuLuc} onChange={(e) => setConHieuLuc(e.target.checked)} /> Chỉ chính
        sách còn hiệu lực
      </label>

      {moi && (
        <form
          className="o luoi-form"
          aria-label="Chính sách mới"
          onSubmit={async (e) => {
            e.preventDefault()
            const body = Object.fromEntries(
              Object.entries(moi).map(([k, v]) => [k, /^\d+$/.test(v) && !k.startsWith('effective') ? Number(v) : v]),
            )
            const r = await t.lam(
              () => goi('/admin/loan-policies', { method: 'POST', body }),
              () => 'Đã thêm chính sách',
            )
            if (r) {
              setMoi(null)
              await taiLai()
            }
          }}
        >
          <label>
            Nhóm bạn đọc
            <select value={moi.user_group} onChange={(e) => setMoi({ ...moi, user_group: e.target.value })}>
              {Object.entries(NHOM).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Loại tài liệu
            <select value={moi.material_type} onChange={(e) => setMoi({ ...moi, material_type: e.target.value })}>
              {Object.entries(LOAI).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {(
            [
              ['max_items', 'Số cuốn tối đa'],
              ['loan_days', 'Số ngày mượn'],
              ['max_renewals', 'Số lần gia hạn'],
              ['renew_days', 'Ngày mỗi lần gia hạn'],
              ['fine_per_day', 'Phạt mỗi ngày trễ (đ)'],
            ] as const
          ).map(([k, nhan]) => (
            <label key={k}>
              {nhan}
              <input type="number" min={0} value={moi[k]} onChange={(e) => setMoi({ ...moi, [k]: e.target.value })} />
            </label>
          ))}
          <label>
            Hiệu lực từ
            <input
              type="date"
              value={moi.effective_from}
              onChange={(e) => setMoi({ ...moi, effective_from: e.target.value })}
            />
          </label>
          <div>
            <button type="submit">Lưu chính sách</button>
          </div>
        </form>
      )}
      <ThongBao t={t} />

      {laQuanTri && (
        <label className="hang">
          Ngày kết thúc khi bấm “Kết thúc”:{' '}
          <input type="date" value={ngayKetThuc} onChange={(e) => setNgayKetThuc(e.target.value)} />
        </label>
      )}
      <Bang aria-label="Chính sách mượn">
        <thead>
          <tr>
            <th>Nhóm</th>
            <th>Loại</th>
            <th className="so">Tối đa</th>
            <th className="so">Ngày mượn</th>
            <th className="so">Gia hạn</th>
            <th className="so">Phạt/ngày</th>
            <th>Hiệu lực</th>
            {laQuanTri && <th />}
          </tr>
        </thead>
        <tbody>
          {ds.map((c) => (
            <tr key={c.id}>
              <td>{NHOM[c.user_group]}</td>
              <td>{LOAI[c.material_type]}</td>
              <td className="so">{c.max_items}</td>
              <td className="so">{c.loan_days}</td>
              <td className="so">
                {c.max_renewals} × {c.renew_days} ngày
              </td>
              <td className="so">{tien(Number(c.fine_per_day))}</td>
              <td>
                {ngay(c.effective_from)} → {c.effective_to ? ngay(c.effective_to) : 'nay'}
              </td>
              {laQuanTri && (
                <td>
                  {!c.effective_to && (
                    <button
                      className="phu"
                      onClick={async () => {
                        const r = await t.lam(
                          () =>
                            goi(`/admin/loan-policies/${c.id}/end`, {
                              method: 'POST',
                              body: { effective_to: ngayKetThuc },
                            }),
                          () => 'Đã kết thúc chính sách',
                        )
                        if (r) await taiLai()
                      }}
                    >
                      Kết thúc
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </Bang>
    </section>
  )
}
