/** Gọi BE 1 qua /api. Lỗi BE trả dạng { code, message, details }. */

export class LoiApi extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
  }
}

export interface Phien {
  access_token: string
  refresh_token: string
  role: string | null
  consent_required: boolean
  user: { id: string; email: string; full_name: string; student_code: string | null }
}

// Khác khóa của web quản trị để hai web không ghi đè phiên của nhau khi chung tên miền
const KHOA = 'smartlib.ban-doc.phien'
/** Phát khi phiên hết hạn hẳn (làm mới cũng không được) để App đưa về màn đăng nhập. */
export const HET_PHIEN = 'smartlib:het-phien'

export function phienHienTai(): Phien | null {
  const s = sessionStorage.getItem(KHOA)
  return s ? (JSON.parse(s) as Phien) : null
}

export function luuPhien(p: Phien | null) {
  if (p) sessionStorage.setItem(KHOA, JSON.stringify(p))
  else sessionStorage.removeItem(KHOA)
}

interface TuyChon {
  method?: string
  body?: unknown
  /** Gửi kèm header Idempotency-Key; giữ nguyên khóa khi thử lại để không tạo giao dịch thứ hai. */
  khoaChongTrung?: string
}

async function gui(path: string, o: TuyChon): Promise<Response> {
  const token = phienHienTai()?.access_token
  try {
    return await fetch(`/api${path}`, {
      method: o.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(o.khoaChongTrung ? { 'Idempotency-Key': o.khoaChongTrung } : {}),
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    })
  } catch {
    throw new LoiApi(0, 'NETWORK', 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
}

async function doc<T>(res: Response): Promise<T> {
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // Proxy có thể trả trang HTML khi BE tắt
  }
  if (!res.ok) throw new LoiApi(res.status, data?.code ?? 'ERROR', data?.message ?? 'Máy chủ đang bận, thử lại sau.', data?.details)
  return data as T
}

// Access token sống 15 phút: nhiều lời gọi cùng gặp 401 thì chỉ làm mới một lần
let dangLamMoi: Promise<boolean> | null = null
function lamMoi(): Promise<boolean> {
  dangLamMoi ??= (async () => {
    const p = phienHienTai()
    if (!p) return false
    const res = await gui('/auth/refresh', { method: 'POST', body: { refresh_token: p.refresh_token } })
    if (res.status === 401 || res.status === 403) return false
    luuPhien(await doc<Phien>(res))
    return true
  })().finally(() => (dangLamMoi = null))
  return dangLamMoi
}

export async function goi<T>(path: string, o: TuyChon = {}): Promise<T> {
  let res = await gui(path, o)
  if (res.status === 401 && phienHienTai()) {
    if (await lamMoi()) res = await gui(path, o)
    else {
      luuPhien(null)
      window.dispatchEvent(new Event(HET_PHIEN))
    }
  }
  return doc<T>(res)
}
