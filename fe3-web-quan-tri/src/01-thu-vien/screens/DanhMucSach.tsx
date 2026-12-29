import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { Bang } from '../../chung/Bang'
import { goi, phienHienTai } from '../../chung/api'
import { Nhan, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'
import { type DauSach, FormDauSach, LOAI_TAI_LIEU } from '../components/FormDauSach'
import '../components/thu-vien.css'

interface BanSach {
  id: string
  barcode: string
  campus_id: string
  campus_code: string
  shelf_code: string | null
  status: 'AVAILABLE' | 'ON_LOAN' | 'ON_HOLD' | 'LOST'
}

const TRANG_THAI_BAN: Record<BanSach['status'], [string, 'tot' | 'xau' | 'cho' | 'thuong']> = {
  AVAILABLE: ['Sẵn trên kệ', 'tot'],
  ON_LOAN: ['Đang mượn', 'thuong'],
  ON_HOLD: ['Giữ cho đặt trước', 'cho'],
  LOST: ['Mất', 'xau'],
}

/** UC-04, UC-30 Danh mục: tra cứu, thêm/sửa đầu sách, thêm bản sách (mã vạch), chuyển kệ, báo mất/hỏng; quản trị nhập hàng loạt. */
export function DanhMucSach({ laQuanTri }: { laQuanTri: boolean }) {
  const coSo = useCoSo()
  const t = useThaoTac()
  const vaiTro = phienHienTai()?.role
  const duocSua = laQuanTri || vaiTro === 'LIBRARIAN'
  const [q, setQ] = useState('')
  const [ds, setDs] = useState<DauSach[] | null>(null)
  const [mo, setMo] = useState<DauSach | null>(null)
  const [ban, setBan] = useState<BanSach[]>([])
  const [moThem, setMoThem] = useState(false)
  const [dangSua, setDangSua] = useState<DauSach | null>(null)
  const [thongBaoDauSach, setThongBaoDauSach] = useState<string | null>(null)
  const [banMoi, setBanMoi] = useState({ barcode: '', shelf_code: '' })

  async function tim() {
    setThongBaoDauSach(null)
    const r = await t.lam(() => goi<{ items: DauSach[] }>(`/titles?q=${encodeURIComponent(q)}&size=50`))
    if (r) setDs(r.items)
  }

  async function moBan(d: DauSach) {
    if (mo?.id === d.id) return setMo(null)
    setThongBaoDauSach(null)
    const r = await t.lam(() => goi<BanSach[]>(`/admin/copies?title_id=${d.id}`))
    if (r) {
      setMo(d)
      setBan(r)
    }
  }

  async function taiBan() {
    if (mo) setBan(await goi<BanSach[]>(`/admin/copies?title_id=${mo.id}`))
  }

  function moFormSua(d: DauSach) {
    setThongBaoDauSach(null)
    setMoThem(false)
    setDangSua((cu) => (cu?.id === d.id ? null : d))
  }

  return (
    <section className="tv-man">
      <div className="tieu-de">
        <h2>Danh mục sách</h2>
        <button
          type="button"
          className="phu"
          onClick={() => {
            setThongBaoDauSach(null)
            setDangSua(null)
            setMoThem((x) => !x)
          }}
        >
          Thêm đầu sách
        </button>
      </div>

      {moThem && (
        <FormDauSach
          cheDo="them"
          onHuy={() => setMoThem(false)}
          onThanhCong={async (r) => {
            setMoThem(false)
            setThongBaoDauSach(`Đã thêm đầu sách “${r.name}”. Thêm bản sách (mã vạch) để bạn đọc mượn được.`)
            setQ(r.name)
            const k = await goi<{ items: DauSach[] }>(`/titles?q=${encodeURIComponent(r.name)}`)
            setDs(k.items)
            const d = k.items.find((x) => x.id === r.id)
            if (d) await moBan(d)
          }}
        />
      )}

      {dangSua && (
        <FormDauSach
          cheDo="sua"
          dauSach={dangSua}
          onHuy={() => setDangSua(null)}
          onThanhCong={(daSua) => {
            setDangSua(null)
            setDs((cu) => (cu ? cu.map((x) => (x.id === daSua.id ? { ...x, ...daSua } : x)) : cu))
            setMo((cu) => (cu && cu.id === daSua.id ? { ...cu, ...daSua } : cu))
            setThongBaoDauSach(`Đã cập nhật đầu sách “${daSua.name}”`)
          }}
        />
      )}

      <form
        className="hang"
        onSubmit={(e) => {
          e.preventDefault()
          tim()
        }}
      >
        <input
          aria-label="Từ khóa"
          placeholder="Tên sách, tác giả, ISBN, chủ đề"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="submit">Tìm</button>
      </form>
      <ThongBao t={t} />
      {thongBaoDauSach && !t.loi && !t.xong && (
        <p role="status" className="xong">
          {thongBaoDauSach}
        </p>
      )}

      {ds && (
        <Bang aria-label="Đầu sách">
          <thead>
            <tr>
              <th>Tên sách</th>
              <th>Tác giả</th>
              <th>ISBN</th>
              <th>Loại</th>
              <th className="so">Còn sẵn / tổng</th>
            </tr>
          </thead>
          <tbody>
            {ds.map((d) => (
              <tr key={d.id} aria-selected={mo?.id === d.id || dangSua?.id === d.id}>
                <td className="ten-sach">
                  <div className="tv-ten-va-sua">
                    <button type="button" className="lien-ket" onClick={() => moBan(d)}>
                      {d.name}
                    </button>
                    {duocSua && (
                      <button type="button" className="phu nho" onClick={() => moFormSua(d)}>
                        <Pencil size={14} aria-hidden="true" />
                        Sửa
                      </button>
                    )}
                  </div>
                </td>
                <td>{d.authors}</td>
                <td>{d.isbn}</td>
                <td>{LOAI_TAI_LIEU[d.material_type ?? ''] ?? d.material_type}</td>
                <td className="so">
                  {d.available_copies} / {d.total_copies}
                </td>
              </tr>
            ))}
            {ds.length === 0 && (
              <tr>
                <td colSpan={5} className="phu">
                  Không tìm thấy đầu sách.
                </td>
              </tr>
            )}
          </tbody>
        </Bang>
      )}

      {mo && (
        <div className="o" data-testid="ban-sach">
          <div className="tieu-de">
            <h3>
              Bản sách của <span className="ten-sach">{mo.name}</span>
            </h3>
            {duocSua && (
              <button type="button" className="phu" onClick={() => moFormSua(mo)}>
                <Pencil size={14} aria-hidden="true" />
                Sửa đầu sách
              </button>
            )}
          </div>
          <form
            className="hang"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await t.lam(
                () =>
                  goi('/admin/copies', {
                    method: 'POST',
                    body: {
                      title_id: mo.id,
                      barcode: banMoi.barcode.trim(),
                      campus_id: coSo.chon,
                      shelf_code: banMoi.shelf_code.trim() || undefined,
                    },
                  }),
                () => `Đã thêm bản sách ${banMoi.barcode}`,
              )
              if (r) {
                setBanMoi({ barcode: '', shelf_code: '' })
                await taiBan()
              }
            }}
          >
            <select aria-label="Cơ sở" value={coSo.chon} onChange={(e) => coSo.setChon(e.target.value)}>
              {coSo.ds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              aria-label="Mã vạch bản mới"
              placeholder="Mã vạch"
              value={banMoi.barcode}
              onChange={(e) => setBanMoi({ ...banMoi, barcode: e.target.value })}
              required
            />
            <input
              aria-label="Kệ"
              placeholder="Mã kệ, ví dụ A1-03"
              value={banMoi.shelf_code}
              onChange={(e) => setBanMoi({ ...banMoi, shelf_code: e.target.value })}
            />
            <button type="submit">Thêm bản sách</button>
          </form>
          <Bang aria-label="Bản sách">
            <thead>
              <tr>
                <th>Mã vạch</th>
                <th>Cơ sở</th>
                <th>Kệ</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ban.map((b) => (
                <DongBanSach key={b.id} b={b} t={t} onDoi={taiBan} />
              ))}
            </tbody>
          </Bang>
        </div>
      )}

      {laQuanTri && <NhapHangLoat />}
    </section>
  )
}

function DongBanSach({ b, t, onDoi }: { b: BanSach; t: ReturnType<typeof useThaoTac>; onDoi: () => Promise<void> }) {
  const [ke, setKe] = useState(b.shelf_code ?? '')
  const [baoMat, setBaoMat] = useState<{ type: 'LOST' | 'DAMAGED'; amount: string; note: string } | null>(null)
  const [ten, loai] = TRANG_THAI_BAN[b.status]
  return (
    <>
      <tr>
        <td>{b.barcode}</td>
        <td>{b.campus_code}</td>
        <td>
          <form
            className="gon tv-form-gon"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await t.lam(
                () => goi(`/admin/copies/${b.id}/shelf`, { method: 'PATCH', body: { shelf_code: ke.trim() } }),
                () => `Đã chuyển ${b.barcode} sang kệ ${ke}`,
              )
              if (r) await onDoi()
            }}
          >
            <input aria-label={`Kệ của ${b.barcode}`} value={ke} onChange={(e) => setKe(e.target.value)} size={8} />
            {ke !== (b.shelf_code ?? '') && <button type="submit">Lưu</button>}
          </form>
        </td>
        <td>
          <Nhan loai={loai}>{ten}</Nhan>
        </td>
        <td>
          {b.status === 'ON_LOAN' && (
            <button className="phu" onClick={() => setBaoMat(baoMat ? null : { type: 'LOST', amount: '', note: '' })}>
              Báo mất / hỏng
            </button>
          )}
        </td>
      </tr>
      {baoMat && (
        <tr>
          <td colSpan={5}>
            <form
              className="hang"
              onSubmit={async (e) => {
                e.preventDefault()
                const r = await t.lam(
                  () =>
                    goi(`/admin/copies/${b.id}/loss`, {
                      method: 'POST',
                      body: { type: baoMat.type, amount: Number(baoMat.amount), note: baoMat.note },
                    }),
                  () => `Đã ghi ${baoMat.type === 'LOST' ? 'mất' : 'hỏng'} sách ${b.barcode}, phạt ${tien(Number(baoMat.amount))}`,
                )
                if (r) {
                  setBaoMat(null)
                  await onDoi()
                }
              }}
            >
              <select
                aria-label="Mất hay hỏng"
                value={baoMat.type}
                onChange={(e) => setBaoMat({ ...baoMat, type: e.target.value as 'LOST' | 'DAMAGED' })}
              >
                <option value="LOST">Mất sách</option>
                <option value="DAMAGED">Hỏng sách</option>
              </select>
              <input
                aria-label="Tiền bồi thường"
                type="number"
                min={0}
                value={baoMat.amount}
                onChange={(e) => setBaoMat({ ...baoMat, amount: e.target.value })}
                required
              />
              <input
                aria-label="Ghi chú"
                value={baoMat.note}
                onChange={(e) => setBaoMat({ ...baoMat, note: e.target.value })}
              />
              <button type="submit">Ghi nhận</button>
            </form>
          </td>
        </tr>
      )}
    </>
  )
}

interface BaoCaoNhap {
  titles: number
  copies: number
  errors: { index: number; barcode?: string; error: string }[]
  imported: boolean
}

const LOI_NHAP: Record<string, string> = {
  MISSING_NAME: 'Thiếu tên sách',
  MISSING_BARCODE: 'Thiếu mã vạch',
  DUPLICATE_IN_FILE: 'Mã vạch trùng trong file',
  BARCODE_EXISTS: 'Mã vạch đã có trong hệ thống',
  UNKNOWN_CAMPUS: 'Sai mã cơ sở',
  CAMPUS_NOT_IN_SCOPE: 'Cơ sở ngoài phạm vi',
}

/** Đọc CSV (dấu phẩy hoặc chấm phẩy, dòng đầu là tên cột). Các dòng cùng ISBN + tên gộp thành một đầu sách. */
export function docCsv(text: string) {
  const dong = text.split(/\r?\n/).filter((x) => x.trim())
  if (dong.length < 2) return []
  const tach = dong[0].includes(';') ? ';' : ','
  const cat = (s: string) => s.split(tach).map((x) => x.trim().replace(/^"(.*)"$/, '$1'))
  const cot = cat(dong[0])
  const nhom = new Map<string, Record<string, unknown> & { copies: Record<string, string>[] }>()
  for (const d of dong.slice(1)) {
    const g = Object.fromEntries(cot.map((c, i) => [c, cat(d)[i] ?? '']))
    const khoa = `${g.isbn}|${g.name}`
    if (!nhom.has(khoa)) {
      nhom.set(khoa, {
        isbn: g.isbn || undefined,
        name: g.name,
        authors: g.authors || undefined,
        publisher: g.publisher || undefined,
        pub_year: g.pub_year ? Number(g.pub_year) : undefined,
        subject: g.subject || undefined,
        material_type: g.material_type || undefined,
        copies: [],
      })
    }
    if (g.barcode) {
      nhom.get(khoa)!.copies.push({ barcode: g.barcode, campus_code: g.campus_code, shelf_code: g.shelf_code || '' })
    }
  }
  return [...nhom.values()]
}

function NhapHangLoat() {
  const t = useThaoTac()
  const [csv, setCsv] = useState('')
  const [bc, setBc] = useState<BaoCaoNhap | null>(null)

  async function chay(dry_run: boolean) {
    const items = docCsv(csv)
    const r = await t.lam(
      () => goi<BaoCaoNhap>('/admin/catalog/import', { method: 'POST', body: { items, dry_run } }),
      (x) =>
        x.imported
          ? `Đã nhập ${x.titles} đầu sách, ${x.copies} bản`
          : `Kiểm tra: ${x.titles} đầu sách, ${x.copies} bản, ${x.errors.length} lỗi`,
    )
    if (r) setBc(r)
  }

  return (
    <div className="o">
      <h3>Nhập hàng loạt (quản trị)</h3>
      <p className="phu">
        Dán CSV xuất từ Excel, dòng đầu là tên cột: isbn, name, authors, publisher, pub_year, subject, material_type,
        barcode, campus_code, shelf_code. Mỗi dòng một bản sách. Luôn bấm Kiểm tra trước khi nhập thật.
      </p>
      <textarea aria-label="Dữ liệu CSV" rows={6} value={csv} onChange={(e) => {
          setCsv(e.target.value)
          setBc(null)
        }} />
      <div className="hang">
        <button className="phu" onClick={() => chay(true)} disabled={!csv.trim()}>
          Kiểm tra
        </button>
        <button onClick={() => chay(false)} disabled={!bc || bc.errors.length > 0 || bc.imported}>
          Nhập thật
        </button>
      </div>
      <ThongBao t={t} />
      {bc && bc.errors.length > 0 && (
        <ul className="loi">
          {bc.errors.map((x, i) => (
            <li key={i}>
              Dòng sách thứ {x.index + 1}
              {x.barcode && ` (mã ${x.barcode})`}: {LOI_NHAP[x.error] ?? x.error}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
