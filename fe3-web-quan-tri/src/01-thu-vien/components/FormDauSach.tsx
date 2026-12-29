import { useEffect, useState } from 'react'
import { goi, LoiApi } from '../../chung/api'

export interface DauSach {
  id: string
  name: string
  authors: string | null
  isbn: string | null
  publisher: string | null
  pub_year: number | null
  subject: string | null
  material_type: string | null
  available_copies: number
  total_copies: number
}

export const LOAI_TAI_LIEU: Record<string, string> = {
  BOOK: 'Sách',
  THESIS: 'Luận văn',
  RARE: 'Sách quý',
}

interface DuLieuForm {
  name: string
  authors: string
  isbn: string
  publisher: string
  pub_year: string
  subject: string
  material_type: string
}

const MAC_DINH: DuLieuForm = {
  name: '',
  authors: '',
  isbn: '',
  publisher: '',
  pub_year: '',
  subject: '',
  material_type: 'BOOK',
}

const TEN_TRUONG: Record<string, string> = {
  name: 'Tên sách',
  authors: 'Tác giả',
  isbn: 'ISBN',
  publisher: 'Nhà xuất bản',
  pub_year: 'Năm xuất bản',
  subject: 'Chủ đề',
  material_type: 'Loại tài liệu',
}

function tuDauSach(d?: DauSach | null): DuLieuForm {
  if (!d) return { ...MAC_DINH }
  return {
    name: d.name ?? '',
    authors: d.authors ?? '',
    isbn: d.isbn ?? '',
    publisher: d.publisher ?? '',
    pub_year: d.pub_year != null ? String(d.pub_year) : '',
    subject: d.subject ?? '',
    material_type: d.material_type ?? 'BOOK',
  }
}

function trichLyDoBe(e: unknown): string {
  if (!(e instanceof LoiApi)) return String(e)
  const details = e.details as { errors?: { loc?: unknown[]; msg?: string }[] } | undefined
  const chiTiet = Array.isArray(details?.errors)
    ? details.errors
        .map((err) => {
          const truongRaw = String(err.loc?.[err.loc.length - 1] ?? '')
          const nhan = TEN_TRUONG[truongRaw] ?? truongRaw
          return nhan ? `${nhan}: ${err.msg ?? 'không hợp lệ'}` : (err.msg ?? '')
        })
        .filter(Boolean)
    : []
  return chiTiet.length > 0 ? `${e.message} (${chiTiet.join('; ')})` : e.message
}

const trimHoacNull = (v: string) => {
  const s = v.trim()
  return s === '' ? null : s
}

interface FormDauSachProps {
  cheDo: 'them' | 'sua'
  dauSach?: DauSach | null
  onThanhCong: (ketQua: DauSach) => Promise<void> | void
  onHuy: () => void
}

/** UC-30: Form thêm hoặc sửa đầu sách; bắt buộc tên sách và hiển thị lý do nếu BE từ chối. */
export function FormDauSach({ cheDo, dauSach, onThanhCong, onHuy }: FormDauSachProps) {
  const [form, setForm] = useState<DuLieuForm>(() => tuDauSach(dauSach))
  const [loi, setLoi] = useState<string | null>(null)
  const [dangLuu, setDangLuu] = useState(false)

  useEffect(() => {
    setForm(tuDauSach(dauSach))
    setLoi(null)
  }, [cheDo, dauSach])

  async function xuLyLuu(e: React.FormEvent) {
    e.preventDefault()
    setLoi(null)

    const ten = form.name.trim()
    if (!ten) {
      setLoi('Tên sách là bắt buộc, không được để trống.')
      return
    }

    const namRaw = form.pub_year.trim()
    let namSo: number | null = null
    if (namRaw !== '') {
      namSo = Number(namRaw)
      if (!Number.isInteger(namSo)) {
        setLoi('Năm xuất bản phải là số nguyên hợp lệ.')
        return
      }
    }

    setDangLuu(true)
    try {
      if (cheDo === 'them') {
        const body = {
          name: ten,
          authors: trimHoacNull(form.authors) ?? undefined,
          isbn: trimHoacNull(form.isbn) ?? undefined,
          publisher: trimHoacNull(form.publisher) ?? undefined,
          pub_year: namSo ?? undefined,
          subject: trimHoacNull(form.subject) ?? undefined,
          material_type: form.material_type || undefined,
        }
        const kq = await goi<DauSach>('/admin/titles', { method: 'POST', body })
        await onThanhCong(kq)
      } else {
        if (!dauSach) return
        const body = {
          name: ten,
          authors: trimHoacNull(form.authors),
          isbn: trimHoacNull(form.isbn),
          publisher: trimHoacNull(form.publisher),
          pub_year: namSo,
          subject: trimHoacNull(form.subject),
          material_type: form.material_type || null,
        }
        const kq = await goi<DauSach>(`/admin/titles/${dauSach.id}`, { method: 'PATCH', body })
        await onThanhCong(kq)
      }
    } catch (err) {
      setLoi(trichLyDoBe(err))
    } finally {
      setDangLuu(false)
    }
  }

  const laSua = cheDo === 'sua'

  return (
    <form
      className="o luoi-form"
      aria-label={laSua ? 'Sửa đầu sách' : 'Đầu sách mới'}
      data-testid={laSua ? 'form-sua-dau-sach' : 'form-them-dau-sach'}
      onSubmit={xuLyLuu}
      noValidate
    >
      <h3 className="ca-hang">{laSua ? `Sửa đầu sách: ${dauSach?.name ?? ''}` : 'Thêm đầu sách mới'}</h3>
      {(
        [
          ['name', 'Tên sách *'],
          ['authors', 'Tác giả'],
          ['isbn', 'ISBN'],
          ['publisher', 'Nhà xuất bản'],
          ['pub_year', 'Năm xuất bản'],
          ['subject', 'Chủ đề'],
        ] as const
      ).map(([k, nhan]) => (
        <label key={k}>
          {nhan}
          <input
            value={form[k]}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            required={k === 'name'}
            maxLength={k === 'name' ? 500 : undefined}
            type={k === 'pub_year' ? 'number' : 'text'}
          />
        </label>
      ))}
      <label>
        Loại tài liệu
        <select value={form.material_type} onChange={(e) => setForm({ ...form, material_type: e.target.value })}>
          {Object.entries(LOAI_TAI_LIEU).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>

      {loi && (
        <p role="alert" className="loi ca-hang" style={{ margin: 0 }}>
          {loi}
        </p>
      )}

      <div className="tv-form-dau-sach-hanh-dong">
        <button type="submit" disabled={dangLuu}>
          {dangLuu ? 'Đang lưu…' : laSua ? 'Lưu thay đổi' : 'Lưu đầu sách'}
        </button>
        <button type="button" className="phu" onClick={onHuy} disabled={dangLuu}>
          Hủy
        </button>
      </div>
    </form>
  )
}
