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

export async function goi<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const token = init.token ?? phienHienTai()?.access_token
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new LoiApi(res.status, data?.code ?? 'ERROR', data?.message ?? res.statusText, data?.details)
  return data as T
}
