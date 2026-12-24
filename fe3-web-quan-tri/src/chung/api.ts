/** Gọi BE 1 qua Traefik (/api). Lỗi BE trả dạng { code, message, details }. */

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

const KHOA = 'smartlib.phien'

export interface Phien {
  access_token: string
  refresh_token: string
  role: string | null
  mfa_required: boolean
  mfa_enrolled: boolean | null
  user: { id: string; email: string; full_name: string }
}

export function phienHienTai(): Phien | null {
  const s = sessionStorage.getItem(KHOA)
  return s ? (JSON.parse(s) as Phien) : null
}

export function luuPhien(p: Phien | null) {
  if (p) sessionStorage.setItem(KHOA, JSON.stringify(p))
  else sessionStorage.removeItem(KHOA)
}

/** Phát khi phiên hết hạn hẳn để App đưa về màn đăng nhập. */
export const HET_PHIEN = 'smartlib:het-phien'

// Nhiều lời gọi cùng gặp 401 thì chỉ làm mới một lần
let dangLamMoi: Promise<boolean> | null = null
function lamMoi(): Promise<boolean> {
  dangLamMoi ??= (async () => {
    const p = phienHienTai()
    if (!p) return false
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: p.refresh_token }),
    })
    if (res.status === 401 || res.status === 403) return false
    if (!res.ok) throw new LoiApi(res.status, 'ERROR', 'Máy chủ đang bận, thử lại sau.')
    luuPhien((await res.json()) as Phien)
    return true
  })().finally(() => (dangLamMoi = null))
  return dangLamMoi
}

export async function goi<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const token = init.token ?? phienHienTai()?.access_token
  const gui = (token: string | undefined) => fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  let res = await gui(token)
  // init.token là token tạm của bước 2FA: không tự làm mới
  if (res.status === 401 && !init.token && phienHienTai()) {
    if (await lamMoi()) res = await gui(phienHienTai()?.access_token)
    else {
      luuPhien(null)
      window.dispatchEvent(new Event(HET_PHIEN))
    }
  }
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // Proxy có thể trả trang HTML khi BE tắt
  }
  if (!res.ok) throw new LoiApi(res.status, data?.code ?? 'ERROR', data?.message ?? res.statusText, data?.details)
  return data as T
}
