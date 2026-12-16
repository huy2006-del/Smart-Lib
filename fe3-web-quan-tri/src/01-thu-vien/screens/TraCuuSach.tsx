import { useState } from 'react'
import { goi, LoiApi } from '../../chung/api'

interface DauSach {
  id: string
  name: string
  authors: string | null
  isbn: string | null
  available_copies: number
  total_copies?: number
}

/** UC-04 Tra cứu đầu sách và số bản còn sẵn (dùng chung API với app bạn đọc). */
export function TraCuuSach() {
  const [q, setQ] = useState('')
  const [ds, setDs] = useState<DauSach[] | null>(null)
  const [loi, setLoi] = useState<string | null>(null)

  async function tim() {
    setLoi(null)
    try {
      const r = await goi<{ items: DauSach[] }>(`/titles?q=${encodeURIComponent(q)}`)
      setDs(r.items)
    } catch (e) {
      setLoi(e instanceof LoiApi ? e.message : String(e))
    }
  }

  return (
    <section>
      <h2>Tra cứu sách</h2>
      <form className="hang" onSubmit={(e) => (e.preventDefault(), tim())}>
        <input aria-label="Từ khóa" placeholder="Tên sách, tác giả, ISBN" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit">Tìm</button>
      </form>
      {loi && <p role="alert" className="loi">{loi}</p>}
      {ds && (
        <table>
          <thead>
            <tr>
              <th>Tên sách</th>
              <th>Tác giả</th>
              <th>ISBN</th>
              <th className="so">Còn sẵn</th>
            </tr>
          </thead>
          <tbody>
            {ds.length === 0 && (
              <tr>
                <td colSpan={4}>Không tìm thấy sách phù hợp</td>
              </tr>
            )}
            {ds.map((s) => (
              <tr key={s.id}>
                <td className="ten-sach">{s.name}</td>
                <td>{s.authors ?? ''}</td>
                <td>{s.isbn ?? ''}</td>
                <td className="so">{s.available_copies}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
