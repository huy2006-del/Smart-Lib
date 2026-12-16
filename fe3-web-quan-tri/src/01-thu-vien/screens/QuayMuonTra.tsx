import { useCallback, useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ChonCoSo, ngay, Nhan, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'

export interface BanDoc {
  id: string
  student_code: string | null
  email: string
  full_name: string
  user_group: string
  status: string
  home_campus_id: string | null
  open_loans: number
  unpaid_fines: number
}

interface LuotMuon {
  id: string
  barcode: string
  title_name: string
  full_name: string
  student_code: string | null
  borrowed_at: string
  due_date: string
  returned_at: string | null
  renew_count: number
  channel: string
}

interface KhoanPhat {
  id: string
  fine_type: string
  amount: number
  status: string
  title_name: string | null
  barcode: string | null
  created_at: string
}

const LOAI_PHAT: Record<string, string> = {
  OVERDUE: 'Trễ hạn',
  LOST: 'Mất sách',
  DAMAGED: 'Hỏng sách',
  ILS_BALANCE: 'Phí từ phần mềm thư viện',
}

const quaHan = (d: string) => new Date(d + 'T23:59:59') < new Date()

/** UC-31, UC-32: mượn/trả tại quầy, tra bạn đọc, xem sách đang mượn và khoản phạt của bạn đọc. */
export function QuayMuonTra({ laQuanTri }: { laQuanTri: boolean }) {
  const coSo = useCoSo()
  const tim = useThaoTac()
  const muon = useThaoTac()
  const tra = useThaoTac()
  const [q, setQ] = useState('')
  const [kq, setKq] = useState<BanDoc[] | null>(null)
  const [banDoc, setBanDoc] = useState<BanDoc | null>(null)
  const [maMuon, setMaMuon] = useState('')
  const [maTra, setMaTra] = useState('')
  const [dangMuon, setDangMuon] = useState<LuotMuon[]>([])
  const [phat, setPhat] = useState<KhoanPhat[]>([])
  const [lyDoMien, setLyDoMien] = useState('')

  const taiBanDoc = useCallback(
    async (b: BanDoc) => {
      if (!coSo.chon) return
      const [l, p, moi] = await Promise.all([
        goi<LuotMuon[]>(`/admin/loans?campus_id=${coSo.chon}&filter=open&user_id=${b.id}`),
        goi<KhoanPhat[]>(`/admin/fines?user_id=${b.id}&status=UNPAID`),
        goi<BanDoc[]>(`/admin/readers?q=${encodeURIComponent(b.student_code ?? b.email)}`),
      ])
      setDangMuon(l)
      setPhat(p)
      setBanDoc(moi.find((x) => x.id === b.id) ?? b)
    },
    [coSo.chon],
  )

  useEffect(() => {
    if (banDoc) taiBanDoc(banDoc).catch(() => undefined)
    // chỉ tải lại khi đổi cơ sở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coSo.chon])

  async function chon(b: BanDoc) {
    setKq(null)
    await tim.lam(() => taiBanDoc(b))
  }

  return (
    <section>
      <div className="tieu-de">
        <h2>Quầy mượn / trả</h2>
        <ChonCoSo coSo={coSo} />
      </div>

      <div className="hai-cot">
        <div className="o">
          <h3>Mượn sách</h3>
          <form
            className="hang"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await tim.lam(() => goi<BanDoc[]>(`/admin/readers?q=${encodeURIComponent(q.trim())}`))
              if (!r) return
              if (r.length === 1) await chon(r[0])
              else setKq(r)
            }}
          >
            <input
              aria-label="Bạn đọc"
              placeholder="Mã số SV, mã thẻ, tên hoặc email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              required
            />
            <button type="submit" disabled={tim.dangChay}>
              Tìm bạn đọc
            </button>
          </form>
          <ThongBao t={tim} />
          {kq && kq.length === 0 && <p className="phu">Không tìm thấy bạn đọc.</p>}
          {kq && kq.length > 1 && (
            <ul className="ds-chon">
              {kq.map((b) => (
                <li key={b.id}>
                  <button className="phu" onClick={() => chon(b)}>
                    {b.full_name} · {b.student_code ?? b.email}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {banDoc && (
            <div className="the-ban-doc" data-testid="ban-doc">
              <div>
                <strong>{banDoc.full_name}</strong> · {banDoc.student_code ?? '—'} · {banDoc.email}
              </div>
              <div>
                {banDoc.status === 'ACTIVE' ? <Nhan loai="tot">Đang hoạt động</Nhan> : <Nhan loai="xau">Đã khóa</Nhan>}{' '}
                Đang mượn {banDoc.open_loans} · Nợ phạt {tien(Number(banDoc.unpaid_fines))}
              </div>
              <form
                className="hang"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const r = await muon.lam(
                    () =>
                      goi<{ loan: { due_date: string }; title_name: string; barcode: string }>('/counter/loans', {
                        method: 'POST',
                        body: { reader: banDoc.student_code ?? banDoc.email, barcode: maMuon.trim(), campus_id: coSo.chon },
                      }),
                    (x) => `Đã cho mượn “${x.title_name}”, hạn trả ${ngay(x.loan.due_date)}`,
                  )
                  if (r) {
                    setMaMuon('')
                    await taiBanDoc(banDoc)
                  }
                }}
              >
                <input
                  aria-label="Mã vạch sách mượn"
                  placeholder="Quét mã vạch"
                  value={maMuon}
                  onChange={(e) => setMaMuon(e.target.value)}
                  required
                />
                <button type="submit" disabled={muon.dangChay}>
                  Cho mượn
                </button>
              </form>
              <ThongBao t={muon} />
            </div>
          )}
        </div>

        <div className="o">
          <h3>Trả sách</h3>
          <form
            className="hang"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await tra.lam(
                () =>
                  goi<{ days_late: number; fine_amount: number; held_for_reservation: boolean }>('/counter/returns', {
                    method: 'POST',
                    body: { barcode: maTra.trim(), campus_id: coSo.chon },
                  }),
                (x) =>
                  [
                    'Đã nhận trả sách',
                    x.days_late > 0 ? `trễ ${x.days_late} ngày, phạt ${tien(Number(x.fine_amount))}` : 'đúng hạn',
                    x.held_for_reservation ? 'để riêng cho bạn đọc đã đặt trước' : '',
                  ]
                    .filter(Boolean)
                    .join(', '),
              )
              if (r) {
                setMaTra('')
                if (banDoc) await taiBanDoc(banDoc)
              }
            }}
          >
            <input
              aria-label="Mã vạch sách trả"
              placeholder="Quét mã vạch"
              value={maTra}
              onChange={(e) => setMaTra(e.target.value)}
              required
            />
            <button type="submit" disabled={tra.dangChay}>
              Nhận trả
            </button>
          </form>
          <ThongBao t={tra} />
        </div>
      </div>

      {banDoc && (
        <>
          <h3>Sách {banDoc.full_name} đang mượn tại cơ sở này</h3>
          <table aria-label="Sách đang mượn">
            <thead>
              <tr>
                <th>Mã vạch</th>
                <th>Tên sách</th>
                <th>Ngày mượn</th>
                <th>Hạn trả</th>
                <th className="so">Gia hạn</th>
              </tr>
            </thead>
            <tbody>
              {dangMuon.map((l) => (
                <tr key={l.id}>
                  <td>{l.barcode}</td>
                  <td className="ten-sach">{l.title_name}</td>
                  <td>{ngay(l.borrowed_at)}</td>
                  <td>{quaHan(l.due_date) ? <Nhan loai="xau">{ngay(l.due_date)} · quá hạn</Nhan> : ngay(l.due_date)}</td>
                  <td className="so">{l.renew_count}</td>
                </tr>
              ))}
              {dangMuon.length === 0 && (
                <tr>
                  <td colSpan={5} className="phu">
                    Không có sách đang mượn.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <h3>Khoản phạt chưa trả</h3>
          <p className="phu">
            Bạn đọc trả phạt trên app (MoMo/VietQR). Thủ thư không miễn phạt; cần miễn thì chuyển quản trị viên.
          </p>
          {laQuanTri && (
            <input
              aria-label="Lý do miễn phạt"
              placeholder="Lý do miễn phạt (ghi vào nhật ký, tối thiểu 3 ký tự)"
              value={lyDoMien}
              onChange={(e) => setLyDoMien(e.target.value)}
              className="rong"
            />
          )}
          <table aria-label="Khoản phạt">
            <thead>
              <tr>
                <th>Loại</th>
                <th>Sách</th>
                <th>Ngày ghi</th>
                <th className="so">Số tiền</th>
                {laQuanTri && <th />}
              </tr>
            </thead>
            <tbody>
              {phat.map((f) => (
                <tr key={f.id}>
                  <td>{LOAI_PHAT[f.fine_type] ?? f.fine_type}</td>
                  <td>{f.title_name ?? '—'}</td>
                  <td>{ngay(f.created_at)}</td>
                  <td className="so">{tien(Number(f.amount))}</td>
                  {laQuanTri && (
                    <td>
                      <button
                        className="phu"
                        disabled={lyDoMien.trim().length < 3}
                        onClick={async () => {
                          await tim.lam(
                            () => goi(`/admin/fines/${f.id}/waive`, { method: 'POST', body: { reason: lyDoMien } }),
                            () => 'Đã miễn khoản phạt',
                          )
                          await taiBanDoc(banDoc)
                        }}
                      >
                        Miễn phạt
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {phat.length === 0 && (
                <tr>
                  <td colSpan={laQuanTri ? 5 : 4} className="phu">
                    Không có khoản phạt chưa trả.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
