/** API tệp in của BE 1 (UC-11): tải ảnh lên kho, gộp thành PDF, xem trước. */
import { goi, LoiApi } from '../../chung/api'

export const SO_ANH_TOI_THIEU = 2
export const SO_ANH_TOI_DA = 30
/** Theo MAX_UPLOAD_MB mặc định của BE 1. BE vẫn kiểm lại, đây chỉ để báo sớm trước khi tải lên. */
export const TONG_MB_TOI_DA = 50

export interface TepIn {
  id: string
  original_name: string
  size_bytes: number
  status: 'UPLOADING' | 'PROCESSING' | 'READY' | 'REJECTED' | 'DELETED'
  page_count: number | null
  reject_reason: string | null
  delete_after: string
}

/** Đọc byte đầu để biết đúng loại ảnh: đuôi tệp có thể đặt sai và BE 1 từ chối khi khai báo không khớp nội dung. */
export async function loaiAnh(f: File): Promise<'image/jpeg' | 'image/png' | null> {
  const b = new Uint8Array(await f.slice(0, 8).arrayBuffer())
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'image/png'
  return null
}

/**
 * Kho dev của BE 1 (STORAGE_MODE=memory) trả URL tuyệt đối http://localhost/api/dev-storage/..., khác nguồn với web
 * nên trình duyệt chặn. Đổi về /api của chính web. URL ký sẵn của S3 giữ nguyên.
 */
function urlKho(url: string) {
  const i = url.indexOf('/dev-storage/')
  return i < 0 ? url : `/api${url.slice(i)}`
}

async function goiKho(url: string, o?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(urlKho(url), o)
  } catch (e) {
    if (o?.signal?.aborted) throw e
    throw new LoiApi(0, 'NETWORK', 'Không kết nối được kho tệp. Kiểm tra mạng rồi thử lại.')
  }
  if (!res.ok) throw new LoiApi(res.status, 'STORAGE_ERROR', 'Kho tệp đang bận, thử lại sau.')
  return res
}

/** Tải một ảnh lên kho, trả về mã tệp để đem gộp. */
export async function taiAnhLen(f: File, loai: string, signal: AbortSignal): Promise<string> {
  const k = await goi<{ file_id: string; upload_url: string; upload_method: string; upload_headers: Record<string, string> }>('/print-files', {
    method: 'POST',
    body: { original_name: f.name.slice(0, 300), content_type: loai, size_bytes: f.size, source: 'UPLOAD' },
  })
  signal.throwIfAborted()
  await goiKho(k.upload_url, { method: k.upload_method, headers: k.upload_headers, body: f, signal })
  return k.file_id
}

export const gopAnh = (ids: string[], ten: string) =>
  goi<TepIn>('/print-files/merge-images', { method: 'POST', body: { file_ids: ids, original_name: ten } })

export const layTep = (id: string) => goi<TepIn>(`/print-files/${encodeURIComponent(id)}`)

/** Tải bản PDF về bộ nhớ trình duyệt: URL xem trước chỉ sống 5 phút và kho dev không khai báo kiểu PDF. */
export async function taiPdf(id: string, signal: AbortSignal): Promise<Blob> {
  const { url } = await goi<{ url: string }>(`/print-files/${encodeURIComponent(id)}/preview`)
  signal.throwIfAborted()
  const res = await goiKho(url, { signal })
  return new Blob([await res.arrayBuffer()], { type: 'application/pdf' })
}
