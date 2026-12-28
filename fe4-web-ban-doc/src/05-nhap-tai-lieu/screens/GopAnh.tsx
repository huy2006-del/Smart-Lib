import { ArrowLeft, ArrowRight, ImagePlus, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LoiApi } from '../../chung/api'
import { BaoKetQua, loiThanhChu } from '../../chung/dung-chung'
import { gopAnh, loaiAnh, SO_ANH_TOI_DA, SO_ANH_TOI_THIEU, taiAnhLen, TONG_MB_TOI_DA } from '../services/tep-in'

interface Anh {
  ma: number
  tep: File
  loai: string
  url: string
  /** Trình duyệt không mở được ảnh này. */
  hong?: boolean
  /** Đã tải lên kho: thử lại thì không tải lần nữa. */
  idTep?: string
}

const SO_LUONG_TAI = 3
const MB = 1024 * 1024
let maTiep = 0

/** UC-11: chọn 2–30 ảnh, sắp thứ tự, gộp thành một PDF rồi chuyển sang màn xem trước. */
export function GopAnh() {
  const [ds, setDs] = useState<Anh[]>([])
  const [ten, setTen] = useState('')
  const [boQua, setBoQua] = useState<string | null>(null)
  const [loi, setLoi] = useState<ReactNode>(null)
  const [tienDo, setTienDo] = useState<string | null>(null)
  const oChon = useRef<HTMLInputElement>(null)
  const dung = useRef<AbortController | null>(null)
  const dsMoi = useRef(ds)
  dsMoi.current = ds

  // Rời màn: dừng tải và trả bộ nhớ ảnh xem trước
  useEffect(
    () => () => {
      dung.current?.abort()
      dsMoi.current.forEach((a) => URL.revokeObjectURL(a.url))
    },
    [],
  )

  async function them(teps: File[]) {
    setLoi(null)
    const saiLoai: string[] = []
    const moi: Anh[] = []
    for (const tep of teps) {
      const loai = await loaiAnh(tep)
      if (loai) moi.push({ ma: ++maTiep, tep, loai, url: URL.createObjectURL(tep) })
      else saiLoai.push(tep.name)
    }
    const cho = SO_ANH_TOI_DA - dsMoi.current.length
    const thua = moi.splice(Math.max(0, cho))
    thua.forEach((a) => URL.revokeObjectURL(a.url))
    setDs((d) => [...d, ...moi])
    setBoQua(
      [
        saiLoai.length && `Không thêm ${saiLoai.join(', ')}: chỉ nhận ảnh JPG hoặc PNG.`,
        thua.length && `Đã bỏ ${thua.length} ảnh vì mỗi tệp tối đa ${SO_ANH_TOI_DA} ảnh.`,
      ]
        .filter(Boolean)
        .join(' ') || null,
    )
  }

  function xoa(a: Anh) {
    URL.revokeObjectURL(a.url)
    setDs((d) => d.filter((x) => x.ma !== a.ma))
    setBoQua(null)
  }

  function doi(i: number, j: number) {
    setDs((d) => {
      const m = [...d]
      ;[m[i], m[j]] = [m[j], m[i]]
      return m
    })
  }

  const tongMb = ds.reduce((s, a) => s + a.tep.size, 0) / MB
  const hong = ds.filter((a) => a.hong)
  const chan =
    ds.length < SO_ANH_TOI_THIEU
      ? `Chọn ít nhất ${SO_ANH_TOI_THIEU} ảnh để gộp.`
      : hong.length
        ? `Không đọc được ${hong.map((a) => a.tep.name).join(', ')}. Xóa ảnh này rồi gộp lại.`
        : tongMb > TONG_MB_TOI_DA
          ? `Tổng dung lượng ${tongMb.toFixed(1)} MB, vượt mức ${TONG_MB_TOI_DA} MB. Bớt ảnh rồi gộp lại.`
          : null
  const dangGui = tienDo !== null

  async function gop() {
    const lan = new AbortController()
    dung.current = lan
    setLoi(null)
    const ids = ds.map((a) => a.idTep)
    const bao = () => setTienDo(`Đang tải ảnh ${ids.filter(Boolean).length}/${ds.length}…`)
    bao()
    try {
      const hang = ds.map((_, i) => i).filter((i) => !ids[i])
      await Promise.all(
        Array.from({ length: SO_LUONG_TAI }, async () => {
          for (let i = hang.shift(); i !== undefined; i = hang.shift()) {
            lan.signal.throwIfAborted()
            const id = await taiAnhLen(ds[i].tep, ds[i].loai, lan.signal)
            ids[i] = id
            const { ma } = ds[i]
            setDs((d) => d.map((a) => (a.ma === ma ? { ...a, idTep: id } : a)))
            bao()
          }
        }),
      )
      setTienDo('Đang gộp thành PDF…')
      const tep = await gopAnh(ids as string[], ten.trim() || 'Tai-lieu-anh.pdf')
      if (!lan.signal.aborted) location.hash = `#/nhap-tai-lieu/${tep.id}`
    } catch (e) {
      if (lan.signal.aborted) return
      lan.abort()
      setLoi(
        e instanceof LoiApi && e.code === 'CONSENT_REQUIRED' ? (
          <>
            Bạn cần đồng ý xử lý dữ liệu trước khi in. <a href="#/tai-khoan/du-lieu">Xem và đồng ý</a>
          </>
        ) : (
          `Chưa gộp được: ${loiThanhChu(e)}.`
        ),
      )
      setTienDo(null)
    }
  }

  return (
    <section>
      <h1>Gộp ảnh để in</h1>
      <p className="muted">
        Chọn {SO_ANH_TOI_THIEU}–{SO_ANH_TOI_DA} ảnh JPG hoặc PNG. Mỗi ảnh thành một trang A4, theo thứ tự bên dưới.
      </p>

      <div
        className="ntl-chon"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (!dangGui) void them([...e.dataTransfer.files])
        }}
      >
        <input
          ref={oChon}
          type="file"
          accept="image/jpeg,image/png"
          multiple
          hidden
          aria-label="Chọn ảnh"
          onChange={(e) => {
            void them([...(e.target.files ?? [])])
            e.target.value = '' // chọn lại đúng tệp vừa xóa vẫn nhận
          }}
        />
        <button
          type="button"
          className={`btn ${ds.length ? 'btn-secondary' : 'btn-primary'}`}
          disabled={dangGui || ds.length >= SO_ANH_TOI_DA}
          onClick={() => oChon.current?.click()}
        >
          <ImagePlus size={20} aria-hidden="true" />
          {ds.length ? 'Thêm ảnh' : 'Chọn ảnh'}
        </button>
        <span className="sm muted">
          {ds.length ? `${ds.length}/${SO_ANH_TOI_DA} ảnh · ${tongMb.toFixed(1)} MB` : 'hoặc kéo ảnh vào đây'}
        </span>
      </div>
      {boQua && (
        <p className="banner banner-warning" role="status">
          {boQua}
        </p>
      )}

      {ds.length > 0 && (
        <form onSubmit={(e) => (e.preventDefault(), void gop())}>
          <ol className="ntl-anh">
            {ds.map((a, i) => (
              <li key={a.ma} className={a.hong ? 'card hong' : 'card'} data-testid="anh">
                <img
                  src={a.url}
                  alt={`Trang ${i + 1}`}
                  onError={() => setDs((d) => d.map((x) => (x.ma === a.ma ? { ...x, hong: true } : x)))}
                />
                <p className="xs ellipsis" title={a.tep.name}>
                  <strong>{i + 1}.</strong> {a.tep.name}
                </p>
                <div className="ntl-nut">
                  <button type="button" className="icon-btn" aria-label={`Đưa ${a.tep.name} lên trước`} disabled={dangGui || i === 0} onClick={() => doi(i, i - 1)}>
                    <ArrowLeft size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Đưa ${a.tep.name} ra sau`}
                    disabled={dangGui || i === ds.length - 1}
                    onClick={() => doi(i, i + 1)}
                  >
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Xóa ${a.tep.name}`} disabled={dangGui} onClick={() => xoa(a)}>
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          <div className="field ntl-ten">
            <label htmlFor="ten-tep">Tên tệp</label>
            <input id="ten-tep" className="input" maxLength={200} placeholder="Tai-lieu-anh.pdf" value={ten} disabled={dangGui} onChange={(e) => setTen(e.target.value)} />
          </div>
          <div className="ntl-gui">
            <button className="btn btn-primary" disabled={dangGui || !!chan}>
              {tienDo ?? 'Gộp và xem trước'}
            </button>
            {chan && <span className="sm muted">{chan}</span>}
          </div>
        </form>
      )}
      <BaoKetQua kq={loi ? { ok: false, chu: loi } : null} />
    </section>
  )
}
