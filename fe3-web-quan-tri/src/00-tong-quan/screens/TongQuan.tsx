import { ArrowDownLeft, ArrowUpRight, Clock, Printer, RefreshCw, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { goi } from '../../chung/api'
import { ngayIso, type CoSo } from '../../chung/dung-chung'
import {
  cacChiSo, demLenhTreo, demSuCoMo, docDanhSach, docSoLuong, VAI_TRO_TONG_QUAN,
  type ChiSo, type VaiTroTongQuan,
} from '../services/chi-so'
import '../components/tong-quan.css'

type TrangThai =
  | { loai: 'dang-tai' }
  | { loai: 'xong'; so: number; gioiHan?: boolean }
  | { loai: 'loi'; loi: string }

const DANG_TAI: TrangThai = { loai: 'dang-tai' }
const KHOA_CO_SO = 'smartlib.co-so' // Dùng cùng lựa chọn cơ sở với các màn hiện có.
const O_SO_LIEU = {
  muon: { ten: 'Lượt mượn hôm nay', moTa: 'Số lượt mượn trong ngày', icon: ArrowUpRight, canhBao: false },
  tra: { ten: 'Lượt trả hôm nay', moTa: 'Số lượt trả trong ngày', icon: ArrowDownLeft, canhBao: false },
  in: { ten: 'Lệnh in hôm nay', moTa: 'Mọi trạng thái lệnh in trong ngày', icon: Printer, canhBao: false },
  'qua-han': { ten: 'Đang quá hạn', moTa: 'Sách chưa trả, đã quá hạn', icon: Clock, canhBao: true },
  treo: { ten: 'Lệnh in treo', moTa: 'Đã nhả quá 2 giờ, chưa có kết quả', icon: Printer, canhBao: true },
  'su-co': { ten: 'Sự cố đang mở', moTa: 'Đợt sự cố còn hiệu lực tại cơ sở', icon: TriangleAlert, canhBao: true },
}

function noiDungLoi(e: unknown): string {
  return e instanceof Error ? e.message : 'Không tải được dữ liệu. Vui lòng thử lại.'
}

/** Tách lỗi tải cơ sở khỏi lỗi của từng nguồn số liệu; không dùng chung state ngoài module. */
function useCoSoTongQuan(vaiTro: VaiTroTongQuan, lanTai: number) {
  const [ds, setDs] = useState<CoSo[]>([])
  const [chon, setChonState] = useState(() => localStorage.getItem(KHOA_CO_SO) ?? '')
  const [loi, setLoi] = useState<string | null>(null)
  const [dangTai, setDangTai] = useState(true)

  useEffect(() => {
    let conHieuLuc = true
    setDangTai(true)
    setLoi(null)
    async function tai() {
      try {
        const c = await goi<CoSo[]>('/campuses')
        if (!Array.isArray(c) || c.some((x) => !x || typeof x.id !== 'string' || typeof x.name !== 'string')) {
          throw new Error('Danh sách cơ sở không hợp lệ.')
        }
        let duocXem = c
        if (vaiTro === 'LIBRARIAN') {
          const me = await goi<{ campus_ids: string[] }>('/me')
          if (!Array.isArray(me?.campus_ids)) throw new Error('Không đọc được phạm vi cơ sở.')
          duocXem = c.filter((x) => me.campus_ids.includes(x.id))
        }
        if (!conHieuLuc) return
        setDs(duocXem)
        setChonState((x) => duocXem.some((k) => k.id === x) ? x : (duocXem[0]?.id ?? ''))
      } catch (e) {
        if (conHieuLuc) {
          setDs([])
          setLoi(noiDungLoi(e))
        }
      } finally {
        if (conHieuLuc) setDangTai(false)
      }
    }
    void tai()
    return () => { conHieuLuc = false }
  }, [vaiTro, lanTai])

  return {
    ds, dangTai, loi,
    chon: ds.some((x) => x.id === chon) ? chon : '',
    setChon(id: string) {
      if (!ds.some((x) => x.id === id)) return
      localStorage.setItem(KHOA_CO_SO, id)
      setChonState(id)
    },
  }
}

function OChiSo({ id, trangThai }: { id: ChiSo; trangThai: TrangThai }) {
  const o = O_SO_LIEU[id]
  const Icon = o.icon
  return (
    <article className="tq-o" aria-label={o.ten} data-testid={'tq-' + id}>
      <div className="tq-o-dau">
        <span className={'tq-icon' + (o.canhBao ? ' tq-icon-canh-bao' : '')}><Icon size={23} aria-hidden="true" /></span>
        <h3>{o.ten}</h3>
      </div>
      {trangThai.loai === 'dang-tai' && <div className="tq-dang-tai" role="status">Đang tải…</div>}
      {trangThai.loai === 'loi' && (
        <div className="tq-loi" role="alert">
          <strong>Không tải được</strong>
          <span>{trangThai.loi}</span>
        </div>
      )}
      {trangThai.loai === 'xong' && (
        <>
          <div className={'tq-so' + (o.canhBao && trangThai.so > 0 ? ' tq-so-canh-bao' : '')} data-testid={'tq-so-' + id}>
            {trangThai.gioiHan ? '≥' : ''}{trangThai.so.toLocaleString('vi-VN')}
          </div>
          {trangThai.gioiHan && <span className="tq-ghi-chu">API giới hạn 500 lệnh; khớp số dòng màn Lệnh in.</span>}
        </>
      )}
      <p className="tq-mo-ta">{o.moTa}</p>
    </article>
  )
}

function LuoiChiSo({ vaiTro, campus, homNay, lanTai }: {
  vaiTro: VaiTroTongQuan; campus: string; homNay: string; lanTai: number
}) {
  const [kq, setKq] = useState<Partial<Record<ChiSo, TrangThai>>>({})
  const [dangTai, setDangTai] = useState(true)

  useEffect(() => {
    let conHieuLuc = true
    setKq({})
    setDangTai(true)
    const loi = (e: unknown): TrangThai => ({ loai: 'loi', loi: noiDungLoi(e) })
    const capNhat = (moi: Partial<Record<ChiSo, TrangThai>>) => {
      if (conHieuLuc) setKq((cu) => ({ ...cu, ...moi }))
    }
    const docSo = (value: unknown): TrangThai => {
      try { return { loai: 'xong', so: docSoLuong(value) } }
      catch (e) { return loi(e) }
    }
    const q = new URLSearchParams({ campus_id: campus, from: homNay, to: homNay })
    const viec: Promise<void>[] = []

    // Ba chỉ số thư viện cùng dùng đúng dữ liệu của màn Báo cáo, không gọi nếu không có quyền.
    if (vaiTro === 'ADMIN' || vaiTro === 'LIBRARIAN') {
      viec.push(goi<{ loans: unknown; returns: unknown; overdue_now: unknown }>(
        '/admin/reports/library?' + q,
      ).then((r) => capNhat({
        muon: docSo(r?.loans), tra: docSo(r?.returns), 'qua-han': docSo(r?.overdue_now),
      })).catch((e) => capNhat({ muon: loi(e), tra: loi(e), 'qua-han': loi(e) })))
    }

    // Không lọc trạng thái: khớp màn Lệnh in khi chọn Mọi trạng thái.
    viec.push(goi<unknown>('/admin/print-jobs?' + q)
      .then((r) => {
        const so = docDanhSach(r).length
        capNhat({ in: { loai: 'xong', so, gioiHan: so >= 500 } })
      }).catch((e) => capNhat({ in: loi(e) })))

    if (vaiTro !== 'ACCOUNTANT') {
      viec.push(goi<unknown>('/admin/print-jobs/stuck')
        .then((r) => capNhat({ treo: { loai: 'xong', so: demLenhTreo(r, campus) } }))
        .catch((e) => capNhat({ treo: loi(e) })))
    }

    // BE trả cả sự cố toàn hệ thống áp dụng tại cơ sở đang chọn.
    viec.push(goi<unknown>('/admin/incidents?' + new URLSearchParams({ campus_id: campus }))
      .then((r) => capNhat({ 'su-co': { loai: 'xong', so: demSuCoMo(r) } }))
      .catch((e) => capNhat({ 'su-co': loi(e) })))

    void Promise.allSettled(viec).then(() => {
      if (conHieuLuc) setDangTai(false)
    })
    return () => { conHieuLuc = false }
  }, [vaiTro, campus, homNay, lanTai])

  return (
    <div className="tq-luoi" aria-label="Số liệu tổng quan" aria-busy={dangTai}>
      {cacChiSo(vaiTro).map((id) => <OChiSo key={id} id={id} trangThai={kq[id] ?? DANG_TAI} />)}
    </div>
  )
}

function NoiDungTongQuan({ vaiTro }: { vaiTro: VaiTroTongQuan }) {
  const [lanTai, setLanTai] = useState(0)
  const [lanTaiCoSo, setLanTaiCoSo] = useState(0)
  const coSo = useCoSoTongQuan(vaiTro, lanTaiCoSo)
  const homNay = ngayIso(new Date())

  useEffect(() => {
    const hen = window.setInterval(() => setLanTai((x) => x + 1), 60_000)
    return () => window.clearInterval(hen)
  }, [])

  const taiLai = () => {
    if (coSo.loi || !coSo.chon) setLanTaiCoSo((x) => x + 1)
    setLanTai((x) => x + 1)
  }
  const loiCoSo: TrangThai = { loai: 'loi', loi: coSo.loi ?? 'Không có cơ sở được cấp quyền.' }

  return (
    <section className="tq-man">
      <div className="tieu-de tq-dau">
        <div>
          <h2>Tổng quan</h2>
          <p className="phu">Ngày {homNay.split('-').reverse().join('/')}</p>
        </div>
        <div className="tq-cong-cu">
          <label>
            Cơ sở
            <select aria-label="Cơ sở tổng quan" value={coSo.chon} disabled={coSo.dangTai || coSo.ds.length === 0}
              onChange={(e) => coSo.setChon(e.target.value)}>
              {!coSo.chon && <option value="">Chọn cơ sở</option>}
              {coSo.ds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <button className="phu" onClick={taiLai} disabled={coSo.dangTai}>
            <RefreshCw size={17} aria-hidden="true" /> Tải lại
          </button>
        </div>
      </div>
      <p className="tq-pham-vi phu">Số liệu theo cơ sở đang chọn · tự cập nhật mỗi phút.</p>
      {coSo.chon && !coSo.dangTai && !coSo.loi ? (
        <LuoiChiSo key={vaiTro + ':' + coSo.chon + ':' + homNay + ':' + lanTai}
          vaiTro={vaiTro} campus={coSo.chon} homNay={homNay} lanTai={lanTai} />
      ) : (
        <div className="tq-luoi" aria-label="Số liệu tổng quan">
          {cacChiSo(vaiTro).map((id) => <OChiSo key={id} id={id} trangThai={coSo.dangTai ? DANG_TAI : loiCoSo} />)}
        </div>
      )}
    </section>
  )
}

export function TongQuan({ vaiTro }: { vaiTro: string | null }) {
  if (!VAI_TRO_TONG_QUAN.includes(vaiTro as VaiTroTongQuan)) {
    return <p role="alert" className="loi">Bạn không có quyền xem trang Tổng quan.</p>
  }
  return <NoiDungTongQuan key={vaiTro} vaiTro={vaiTro as VaiTroTongQuan} />
}
