import { useState } from 'react'
import { BaoKetQua, type KetQua, loiThanhChu, ngay, ngayCua, Nhan, tien, TrangThaiTai, useTai } from '../../chung/dung-chung'
import { ThanhToan } from '../components/ThanhToan'
import { type KhoanPhat, layPhat, type PhieuThanhToan, traPhat } from '../services/tai-khoan'

const LOAI: Record<KhoanPhat['fine_type'], string> = {
  OVERDUE: 'Trả sách trễ hạn',
  LOST: 'Làm mất sách',
  DAMAGED: 'Làm hỏng sách',
  ILS_BALANCE: 'Phí theo phần mềm thư viện',
}

/** Phạt trễ hạn còn cộng theo ngày cho tới khi trả sách, nên chưa thu được. */
const dangCong = (f: KhoanPhat) => f.fine_type === 'OVERDUE' && !!f.loan_id && !f.returned_at

/** UC-10, UC-17 (AD-10, AD-17): xem và trả phí phạt. */
export function PhiPhat({ taiLaiHoSo }: { taiLaiHoSo: () => Promise<void> }) {
  const ds = useTai(layPhat)
  const [phieu, setPhieu] = useState<{ f: KhoanPhat; p: PhieuThanhToan } | null>(null)
  const [kq, setKq] = useState<KetQua | null>(null)
  const [dangGui, setDangGui] = useState<string | null>(null)

  async function xong(r: KetQua) {
    setPhieu(null)
    setKq(r)
    await Promise.all([ds.taiLai(), taiLaiHoSo()])
  }

  async function tra(f: KhoanPhat) {
    setDangGui(f.id)
    setKq(null)
    try {
      const r = await traPhat(f.id, crypto.randomUUID())
      if (r.payment) setPhieu({ f: r, p: r.payment })
      else await xong({ ok: true, chu: `Khoản phạt ${tien(r.amount)} đã được thanh toán.` })
    } catch (e) {
      await xong({ ok: false, chu: `Chưa trả được: ${loiThanhChu(e)}. Khoản phạt vẫn giữ nguyên.` })
    }
    setDangGui(null)
  }

  const chuaTra = ds.data?.filter((f) => f.status === 'UNPAID') ?? []
  const daXuLy = ds.data?.filter((f) => f.status !== 'UNPAID') ?? []
  const tong = chuaTra.reduce((s, f) => s + Number(f.amount), 0)

  return (
    <section>
      <h1>Phí phạt</h1>
      <BaoKetQua kq={kq} />
      {!ds.data || ds.loi ? (
        <TrangThaiTai loi={ds.loi} taiLai={ds.taiLai} />
      ) : (
        <>
          {chuaTra.length === 0 ? (
            <p className="muted trong">Bạn không còn khoản phạt nào chưa trả.</p>
          ) : (
            <p className="tong">
              Chưa trả <strong className="num">{tien(tong)}</strong>
            </p>
          )}
          <ul className="ds">
            {chuaTra.map((f) => (
              <li key={f.id} className="card dong" data-testid="khoan-phat">
                <div className="dong-chinh">
                  <h2>{LOAI[f.fine_type]}</h2>
                  <p className="sm muted">
                    {[
                      f.title_name,
                      f.fine_type === 'OVERDUE' && f.due_date && `Hạn ${ngay(f.due_date)}`,
                      f.returned_at && `Trả ${ngayCua(f.returned_at)}`,
                      f.fine_type !== 'OVERDUE' && f.note,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <strong className="so-tien num">{tien(f.amount)}</strong>
                <div className="dong-nut">
                  {dangCong(f) ? (
                    <span className="sm muted">Trả sách trước, phạt đang cộng theo ngày</span>
                  ) : (
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={dangGui !== null}
                      aria-label={`Trả ${tien(f.amount)}, ${LOAI[f.fine_type]}`}
                      onClick={() => void tra(f)}
                    >
                      {dangGui === f.id ? 'Đang tạo…' : 'Trả phí'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {daXuLy.length > 0 && (
            <>
              <h2 className="muc-phu">Đã xử lý</h2>
              <ul className="card ds-gon">
                {daXuLy.map((f) => (
                  <li key={f.id}>
                    <span className="grow">
                      {LOAI[f.fine_type]}
                      {f.title_name && <span className="sm muted"> · {f.title_name}</span>}
                    </span>
                    <span className="num">{tien(f.amount)}</span>
                    {f.status === 'PAID' ? (
                      <Nhan loai="success">Đã trả {ngayCua(f.updated_at)}</Nhan>
                    ) : (
                      <Nhan loai="neutral">Được miễn {ngayCua(f.updated_at)}</Nhan>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {phieu && <ThanhToan phat={phieu.f} phieu={phieu.p} onXong={(r) => void xong(r)} />}
    </section>
  )
}
