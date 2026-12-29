import { useEffect, useState } from 'react'
import { goi } from '../chung/api'

interface Title {
  id: string
  name: string
  authors: string | null
  isbn: string | null
  subject: string | null
  publisher: string | null
  pub_year: number | null
  material_type: string
}
interface Result extends Title { available_copies: number; total_copies: number }
interface Detail extends Title {
  availability: { campus_id: string; name: string; available: number; total: number }[]
  shelves: { campus_id: string; shelf_code: string | null; status: string }[]
  waiting_reservations: number
}

export const pageSize = 12
const colors = ['#18655b', '#aa402b', '#293c72', '#67415d', '#27566c', '#714617']
const kinds: Record<string, string> = { BOOK: 'Sách', THESIS: 'Luận văn', RARE: 'Tài liệu quý' }

function book(t: Title, note: string) {
  const cover = colors[parseInt(t.id.slice(0, 6), 16) % colors.length]
  return {
    id: t.id, title: t.name, author: t.authors || 'Chưa rõ tác giả',
    category: t.subject || kinds[t.material_type] || t.material_type,
    year: t.pub_year, isbn: t.isbn, publisher: t.publisher, note,
    cover, spine: cover, end: '#172620', illustration: '',
  }
}
export type Book = ReturnType<typeof book>

// Chỉ trang trí màn đăng nhập. Danh mục cần phiên xác thực.
const illustrations: Book[] = Array.from({ length: pageSize }, (_, i) => ({
  id: String(i), title: '', author: '', category: 'Smart-Lib', year: null, isbn: null,
  publisher: null, note: '', cover: '#eee', spine: '#333', end: '#222', illustration: '/folio/' + i + '.webp',
}))

const detail = (id: string) => goi<Detail>('/titles/' + encodeURIComponent(id))
type Catalog = { books: Book[]; total: number; error?: string; loading?: boolean }

export function useCatalog(active: boolean, query: string, page: number, shelf: string[] | null, refresh: number) {
  const [data, setData] = useState<Catalog>({ books: [], total: 0, loading: true })
  useEffect(() => {
    if (!active) return
    let current = true
    setData({ books: [], total: 0, loading: true })
    async function load(): Promise<Catalog> {
      if (shelf) {
        const records = await Promise.all(shelf.slice((page - 1) * pageSize, page * pageSize).map(detail))
        return { total: shelf.length, books: records.map(t => book(t, t.availability.map(a => a.name + ' · ' + a.available + '/' + a.total).join(', '))) }
      }
      const params = new URLSearchParams({ q: query.trim(), page: String(page), size: String(pageSize) })
      const { items, total } = await goi<{ items: Result[]; total: number }>('/titles?' + params)
      return { total, books: items.map(t => book(t, 'Còn ' + t.available_copies + '/' + t.total_copies + ' bản')) }
    }
    const timer = setTimeout(() => {
      load().then(result => { if (current) setData(result) })
        .catch(e => { if (current) setData({ books: [], total: 0, error: e.message || 'Không tải được danh mục' }) })
    }, query ? 250 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [active, query, page, shelf, refresh])
  return active ? data : { books: illustrations, total: 0 } as Catalog
}

export function useAvailability(id?: string) {
  const [data, setData] = useState<Detail>()
  const [error, setError] = useState('')
  useEffect(() => {
    setError('')
    setData(undefined)
    if (!id) return
    let current = true
    detail(id).then(t => { if (current) setData(t) })
      .catch(() => { if (current) setError('Không tải được tồn kho.') })
    return () => { current = false }
  }, [id])
  return { data: data?.id === id ? data : undefined, error }
}

export const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
