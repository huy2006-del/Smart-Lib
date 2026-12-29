import { Bang } from '../../chung/Bang'
import { BookDown, BookUp } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { goi, LoiApi, phienHienTai } from '../../chung/api'
import { ChonCoSo, ngay, ngayGio, Nhan, ThongBao, tien, useCoSo, useThaoTac } from '../../chung/dung-chung'
import { LY_DO_XUNG_DOT, XungDotOffline, type XungDotOfflineItem } from './XungDotOffline'
import '../components/thu-vien.css'

export interface BanDoc {
  id: string
  student_code: string | null
  email: string
  full_name: string
  user_group: string
  status: string
  home_campus_id: string | null
  open_loans: number
  unpaid_fines: number
}

interface LuotMuon {
  id: string
  barcode: string
  title_name: string
  full_name: string
  student_code: string | null
  borrowed_at: string
  due_date: string
  returned_at: string | null
  renew_count: number
  channel: string
}

interface KhoanPhat {
  id: string
  fine_type: string
  amount: number
  status: string
  title_name: string | null
  barcode: string | null
  created_at: string
}

interface GiaoDichTam {
  client_txn_id: string
  campus_id: string
  type: 'BORROW' | 'RETURN'
  reader: string | null
  barcode: string
  occurred_at: string
  seq: number
  reader_name?: string | null
}

interface KetQuaDongBoItem {
  client_txn_id: string
  result: 'APPLIED' | 'DUPLICATE' | 'CONFLICT' | string
  loan_id?: string | null
  fine_amount?: number | null
  reason?: string | null
  message?: string | null
}

interface KetQuaThaoTac {
  thongBao: string
}

const LOAI_PHAT: Record<string, string> = {
  OVERDUE: 'Trễ hạn',
  LOST: 'Mất sách',
  DAMAGED: 'Hỏng sách',
  ILS_BALANCE: 'Phí từ phần mềm thư viện',
}

const KHOA_HANG_DOI = 'smartlib.quay.hang-doi.v1'
const KHOA_SEQ = 'smartlib.quay.seq.v1'
const KHOA_TS_CUOI = 'smartlib.quay.last-ts.v1'
const KHOA_BAN_DOC_CACHE = 'smartlib.quay.ban-doc-cache.v1'
const KHOA_CO_SO_CACHE = 'smartlib.quay.co-so-cache.v1'
const KHOA_SYNC_LOCK = 'smartlib.quay.sync-lock.v1'
const KICH_THUOC_LO_DONG_BO = 500

const quaHan = (d: string) => new Date(d + 'T23:59:59') < new Date()

function docJson<T>(key: string, macDinh: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : macDinh
  } catch {
    return macDinh
  }
}

function ghiJsonAnToan(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch {
    // Bỏ qua lỗi đầy bộ nhớ cho cache phụ
  }
}

function taoUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function docHangDoi(): GiaoDichTam[] {
  const ds = docJson<GiaoDichTam[]>(KHOA_HANG_DOI, [])
  return Array.isArray(ds) ? [...ds].sort((a, b) => a.seq - b.seq) : []
}

function ghiHangDoi(ds: GiaoDichTam[]): GiaoDichTam[] {
  const sapXep = [...ds].sort((a, b) => a.seq - b.seq)
  localStorage.setItem(KHOA_HANG_DOI, JSON.stringify(sapXep))
  return sapXep
}

function laySeqTiepTheo(hangDoiHienTai: GiaoDichTam[]): number {
  const maxTrongHangDoi = hangDoiHienTai.reduce((m, x) => Math.max(m, x.seq), 0)
  const daLuu = Number(localStorage.getItem(KHOA_SEQ) ?? '0')
  const tiepTheo = Math.max(maxTrongHangDoi, Number.isFinite(daLuu) ? daLuu : 0) + 1
  localStorage.setItem(KHOA_SEQ, String(tiepTheo))
  return tiepTheo
}

function taoThoiDiemDonDieu(): string {
  const bayGio = Date.now()
  const cuoi = Number(localStorage.getItem(KHOA_TS_CUOI) ?? '0')
  // Giữ mốc thời gian tăng nghiêm ngặt khi thao tác liên tiếp trong 1ms, không vượt quá biên 5 phút của BE 1
  const moc = Number.isFinite(cuoi) && bayGio <= cuoi && cuoi - bayGio < 60_000 ? cuoi + 1 : bayGio
  localStorage.setItem(KHOA_TS_CUOI, String(moc))
  return new Date(moc).toISOString()
}

function themVaoHangDoi(
  gd: Omit<GiaoDichTam, 'client_txn_id' | 'occurred_at' | 'seq'> & { client_txn_id?: string },
): { item: GiaoDichTam; ds: GiaoDichTam[] } {
  const hienTai = docHangDoi()
  const trung = gd.client_txn_id ? hienTai.find((x) => x.client_txn_id === gd.client_txn_id) : undefined
  if (trung) return { item: trung, ds: hienTai }
  const item: GiaoDichTam = {
    client_txn_id: gd.client_txn_id ?? taoUuid(),
    campus_id: gd.campus_id,
    type: gd.type,
    reader: gd.reader,
    barcode: gd.barcode,
    occurred_at: taoThoiDiemDonDieu(),
    seq: laySeqTiepTheo(hienTai),
    reader_name: gd.reader_name ?? null,
  }
  const ds = ghiHangDoi([...hienTai, item])
  return { item, ds }
}

function xoaKhoiHangDoiTheoIds(ids: Set<string>): GiaoDichTam[] {
  const hienTai = docHangDoi()
  const conLai = hienTai.filter((x) => !ids.has(x.client_txn_id))
  return ghiHangDoi(conLai)
}

function luuBanDocCache(dsMoi: BanDoc[]): void {
  if (dsMoi.length === 0) return
  const cu = docJson<BanDoc[]>(KHOA_BAN_DOC_CACHE, [])
  const map = new Map<string, BanDoc>()
  for (const b of cu) map.set(b.id, b)
  for (const b of dsMoi) map.set(b.id, b)
  const danhSach = Array.from(map.values()).slice(-100)
  ghiJsonAnToan(KHOA_BAN_DOC_CACHE, danhSach)
}

function timBanDocTrongCache(q: string): BanDoc[] {
  const tuKhoa = q.trim().toLowerCase()
  const cache = docJson<BanDoc[]>(KHOA_BAN_DOC_CACHE, [])
  if (!tuKhoa) return cache.slice(0, 20)
  return cache.filter(
    (b) =>
      b.full_name.toLowerCase().includes(tuKhoa) ||
      (b.student_code ?? '').toLowerCase().includes(tuKhoa) ||
      b.email.toLowerCase().includes(tuKhoa),
  )
}

function laLoiMatKetNoi(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  if (e instanceof LoiApi) {
    return e.status === 0 || e.status === 502 || e.status === 504 || (e.status === 503 && e.code === 'ERROR')
  }
  return e instanceof TypeError || e instanceof SyntaxError || (e instanceof DOMException && e.name === 'AbortError')
}

async function kiemTraMayChu(timeoutMs = 3000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal })
    if (!res.ok) return false
    const data = (await res.json()) as { status?: string }
    return data?.status === 'ok'
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

let khoaDongBoTrongTab: Promise<void> | null = null
let canDongBoLai = false
const ID_TAB = taoUuid()

async function chayDocQuyenDongBo(tacVu: () => Promise<void>): Promise<void> {
  if (khoaDongBoTrongTab) {
    canDongBoLai = true
    return khoaDongBoTrongTab
  }

  const thucThi = async () => {
    try {
      do {
        canDongBoLai = false
        const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
        if (locks?.request) {
          await locks.request('smartlib-quay-dong-bo', { mode: 'exclusive' }, async () => {
            await tacVu()
          })
        } else {
          const bayGio = Date.now()
          const lock = docJson<{ owner: string; exp: number } | null>(KHOA_SYNC_LOCK, null)
          if (lock && lock.owner !== ID_TAB && lock.exp > bayGio) return
          ghiJsonAnToan(KHOA_SYNC_LOCK, { owner: ID_TAB, exp: bayGio + 15_000 })
          try {
            await tacVu()
          } finally {
            const hienTai = docJson<{ owner: string; exp: number } | null>(KHOA_SYNC_LOCK, null)
            if (hienTai?.owner === ID_TAB) localStorage.removeItem(KHOA_SYNC_LOCK)
          }
        }
      } while (canDongBoLai)
    } finally {
      khoaDongBoTrongTab = null
    }
  }

  khoaDongBoTrongTab = thucThi()
  return khoaDongBoTrongTab
}

/** UC-31, UC-32, AD-31: mượn/trả tại quầy, lưu tạm khi mất mạng, đồng bộ theo thứ tự và xử lý xung đột. */
export function QuayMuonTra({ laQuanTri }: { laQuanTri: boolean }) {
  const coSo = useCoSo()
  const tim = useThaoTac()
  const muon = useThaoTac()
  const tra = useThaoTac()

  const [tab, setTab] = useState<'quay' | 'xung-dot'>('quay')
  const [coKetNoi, setCoKetNoi] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [dangDongBo, setDangDongBo] = useState(false)
  const [hangDoi, setHangDoi] = useState<GiaoDichTam[]>(() => docHangDoi())
  const [soXungDot, setSoXungDot] = useState(0)
  const [phienDongBo, setPhienDongBo] = useState(0)
  const [tinDongBo, setTinDongBo] = useState<{ loai: 'xong' | 'loi' | 'canh-bao'; noiDung: string } | null>(null)

  const [q, setQ] = useState('')
  const [kq, setKq] = useState<BanDoc[] | null>(null)
  const [timTuCache, setTimTuCache] = useState(false)
  const [banDoc, setBanDoc] = useState<BanDoc | null>(null)
  const [maBanDocMuon, setMaBanDocMuon] = useState('')
  const [maMuon, setMaMuon] = useState('')
  const [maTra, setMaTra] = useState('')
  const [dangMuon, setDangMuon] = useState<LuotMuon[]>([])
  const [phat, setPhat] = useState<KhoanPhat[]>([])
  const [lyDoMien, setLyDoMien] = useState('')

  const coKetNoiRef = useRef(coKetNoi)
  const capNhatKetNoi = useCallback((ok: boolean) => {
    coKetNoiRef.current = ok
    setCoKetNoi(ok)
  }, [])
  const banDocRef = useRef(banDoc)
  banDocRef.current = banDoc
  const coSoChonRef = useRef(coSo.chon)
  coSoChonRef.current = coSo.chon
  const coSoDsRef = useRef(coSo.ds)
  coSoDsRef.current = coSo.ds
  const taiLaiCoSo = coSo.taiLai

  useEffect(() => {
    if (coSo.ds.length > 0) {
      ghiJsonAnToan(
        KHOA_CO_SO_CACHE,
        coSo.ds.map((c) => ({ id: c.id, name: c.name })),
      )
    }
  }, [coSo.ds])

  const tenCoSo = useCallback(
    (id: string) => {
      const tuState = coSo.ten(id)
      if (tuState) return tuState
      const cache = docJson<{ id: string; name: string }[]>(KHOA_CO_SO_CACHE, [])
      return cache.find((c) => c.id === id)?.name ?? id.slice(0, 8)
    },
    [coSo],
  )

  const taiSoXungDot = useCallback(async (campusId?: string) => {
    const cid = campusId ?? coSoChonRef.current
    if (!cid || !phienHienTai()?.access_token) return
    try {
      const ds = await goi<XungDotOfflineItem[]>(`/counter/conflicts?campus_id=${cid}`)
      setSoXungDot(ds.length)
    } catch {
      // Bỏ qua khi đang mất mạng hoặc chưa lấy được danh sách xung đột
    }
  }, [])

  const taiBanDoc = useCallback(
    async (b: BanDoc) => {
      if (!coSo.chon) return
      const [l, p, moi] = await Promise.all([
        goi<LuotMuon[]>(`/admin/loans?campus_id=${coSo.chon}&filter=open&user_id=${b.id}`),
        goi<KhoanPhat[]>(`/admin/fines?user_id=${b.id}&status=UNPAID`),
        goi<BanDoc[]>(`/admin/readers?q=${encodeURIComponent(b.student_code ?? b.email)}`),
      ])
      luuBanDocCache(moi)
      const banDocMoi = moi.find((x) => x.id === b.id) ?? b
      setDangMuon(l)
      setPhat(p)
      setBanDoc(banDocMoi)
      setMaBanDocMuon(banDocMoi.student_code ?? banDocMoi.email)
    },
    [coSo.chon],
  )

  const dongBoTatCa = useCallback(async () => {
    if (!phienHienTai()?.access_token) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      capNhatKetNoi(false)
      return
    }

    await chayDocQuyenDongBo(async () => {
      const hienTai = docHangDoi()
      setHangDoi(hienTai)
      if (hienTai.length === 0) return

      setDangDongBo(true)
      let soApDung = 0
      let soTrung = 0
      const dsXungDotMoi: { barcode: string; reason: string }[] = []

      try {
        while (true) {
          const conLai = docHangDoi()
          if (conLai.length === 0) break

          // Gửi theo từng đoạn liên tiếp cùng cơ sở để giữ thứ tự toàn cục tuyệt đối
          const cid = conLai[0].campus_id
          const lo: GiaoDichTam[] = []
          for (const g of conLai) {
            if (g.campus_id !== cid || lo.length >= KICH_THUOC_LO_DONG_BO) break
            lo.push(g)
          }

          const kqLo = await goi<KetQuaDongBoItem[]>('/counter/sync', {
            method: 'POST',
            body: {
              campus_id: cid,
              transactions: lo.map((g) => ({
                client_txn_id: g.client_txn_id,
                type: g.type,
                reader: g.type === 'BORROW' ? g.reader : null,
                barcode: g.barcode,
                occurred_at: g.occurred_at,
              })),
            },
          })

          const daXuLyIds = new Set<string>()
          const mapLo = new Map(lo.map((x) => [x.client_txn_id, x]))
          for (const k of kqLo) {
            if (k.result === 'APPLIED') {
              soApDung += 1
              daXuLyIds.add(k.client_txn_id)
            } else if (k.result === 'DUPLICATE') {
              soTrung += 1
              daXuLyIds.add(k.client_txn_id)
            } else if (k.result === 'CONFLICT') {
              const goc = mapLo.get(k.client_txn_id)
              dsXungDotMoi.push({
                barcode: goc?.barcode ?? k.client_txn_id,
                reason: k.reason ?? 'CONFLICT',
              })
              daXuLyIds.add(k.client_txn_id)
            }
          }

          if (daXuLyIds.size === 0) break
          const sauKhiXoa = xoaKhoiHangDoiTheoIds(daXuLyIds)
          setHangDoi(sauKhiXoa)
        }

        capNhatKetNoi(true)
        if (coSoDsRef.current.length === 0) {
          taiLaiCoSo().catch(() => undefined)
        }
        if (soApDung > 0 && banDocRef.current) {
          taiBanDoc(banDocRef.current).catch(() => undefined)
        }
        await taiSoXungDot()
        if (dsXungDotMoi.length > 0) {
          setPhienDongBo((n) => n + 1)
        }

        const tong = soApDung + soTrung + dsXungDotMoi.length
        if (tong > 0) {
          const chiTiet = [
            soApDung > 0 ? `${soApDung} áp dụng thành công` : '',
            soTrung > 0 ? `${soTrung} bản trùng được bỏ qua` : '',
            dsXungDotMoi.length > 0 ? `${dsXungDotMoi.length} xung đột đưa vào danh sách xử lý` : '',
          ]
            .filter(Boolean)
            .join(', ')
          setTinDongBo({
            loai: dsXungDotMoi.length > 0 ? 'canh-bao' : 'xong',
            noiDung:
              dsXungDotMoi.length > 0
                ? `Đã đồng bộ theo thứ tự (${chiTiet}): ${dsXungDotMoi
                    .map((x) => `${x.barcode} (${LY_DO_XUNG_DOT[x.reason] ?? x.reason})`)
                    .join('; ')}.`
                : `Đã đồng bộ theo thứ tự: ${chiTiet}.`,
          })
        }
      } catch (e) {
        if (laLoiMatKetNoi(e)) {
          capNhatKetNoi(false)
          setTinDongBo({
            loai: 'canh-bao',
            noiDung: 'Mất kết nối trong lúc đồng bộ. Các giao dịch chưa gửi vẫn được giữ nguyên trên máy.',
          })
        } else if (e instanceof LoiApi && e.status === 401) {
          setTinDongBo({
            loai: 'loi',
            noiDung: 'Phiên đăng nhập đã hết hạn. Giao dịch tạm vẫn được giữ trên máy, hãy đăng nhập lại để đồng bộ.',
          })
        } else {
          setTinDongBo({
            loai: 'loi',
            noiDung: `Đồng bộ tạm dừng: ${e instanceof LoiApi ? e.message : String(e)}`,
          })
        }
      } finally {
        setDangDongBo(false)
      }
    })
  }, [capNhatKetNoi, taiBanDoc, taiLaiCoSo, taiSoXungDot])

  const kiemTraVaDongBo = useCallback(async () => {
    const ok = await kiemTraMayChu()
    capNhatKetNoi(ok)
    if (ok) {
      if (coSoDsRef.current.length === 0) {
        taiLaiCoSo().catch(() => undefined)
      }
      if (docHangDoi().length > 0) {
        await dongBoTatCa()
      } else {
        await taiSoXungDot()
      }
    }
    return ok
  }, [capNhatKetNoi, dongBoTatCa, taiLaiCoSo, taiSoXungDot])

  useEffect(() => {
    if (banDoc) taiBanDoc(banDoc).catch(() => undefined)
    // chỉ tải lại khi đổi cơ sở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coSo.chon])

  useEffect(() => {
    if (coSo.chon && coKetNoi) {
      taiSoXungDot(coSo.chon)
    }
  }, [coSo.chon, coKetNoi, taiSoXungDot])

  useEffect(() => {
    kiemTraVaDongBo()

    const onOnline = () => {
      void kiemTraVaDongBo()
    }
    const onOffline = () => {
      capNhatKetNoi(false)
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === KHOA_HANG_DOI) {
        setHangDoi(docHangDoi())
      }
    }

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('storage', onStorage)
    }
  }, [capNhatKetNoi, kiemTraVaDongBo])

  useEffect(() => {
    if (coKetNoi && hangDoi.length === 0) return
    const id = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void kiemTraVaDongBo()
      }
    }, 5000)
    return () => window.clearInterval(id)
  }, [coKetNoi, hangDoi.length, kiemTraVaDongBo])

  async function chon(b: BanDoc) {
    setKq(null)
    setTimTuCache(false)
    setBanDoc(b)
    setMaBanDocMuon(b.student_code ?? b.email)
    if (!coKetNoiRef.current) {
      setDangMuon([])
      setPhat([])
      return
    }
    await tim.lam(async () => {
      try {
        await taiBanDoc(b)
      } catch (e) {
        if (laLoiMatKetNoi(e)) {
          capNhatKetNoi(false)
          setDangMuon([])
          setPhat([])
          return
        }
        throw e
      }
    })
  }

  function luuTamGiaoDich(gd: Omit<GiaoDichTam, 'client_txn_id' | 'occurred_at' | 'seq'>): GiaoDichTam {
    const { item, ds } = themVaoHangDoi(gd)
    setHangDoi(ds)
    return item
  }

  async function guiHoacLuuTam(p: {
    type: 'BORROW' | 'RETURN'
    reader: string | null
    barcode: string
    khiThanhCongOnline: () => Promise<string>
    xoaInput: () => void
  }): Promise<KetQuaThaoTac> {
    const luuTamVaBao = (tienTo: string): KetQuaThaoTac => {
      let readerOffline = p.reader
      if (p.type === 'BORROW') {
        const goc = p.reader ?? ''
        readerOffline = goc.includes('@') && banDoc?.student_code ? banDoc.student_code : goc
        if (!readerOffline || readerOffline.includes('@')) {
          throw new LoiApi(
            422,
            'READER_ID_REQUIRED',
            'Chế độ mất mạng chỉ đồng bộ theo mã số SV hoặc mã thẻ (không dùng email).',
          )
        }
      }
      const item = luuTamGiaoDich({
        campus_id: coSo.chon,
        type: p.type,
        reader: p.type === 'BORROW' ? readerOffline : null,
        barcode: p.barcode,
        reader_name: p.type === 'BORROW' ? (banDoc?.full_name ?? null) : null,
      })
      p.xoaInput()
      const nhanLoai = p.type === 'BORROW' ? `mượn sách ${p.barcode} cho ${readerOffline}` : `trả sách ${p.barcode}`
      return {
        thongBao: `${tienTo} đã lưu tạm giao dịch ${nhanLoai} (mã ${item.client_txn_id.slice(0, 8)}…). Sẽ đồng bộ theo thứ tự khi có mạng.`,
      }
    }

    const canXepHang = !coKetNoiRef.current || docHangDoi().some((x) => x.campus_id === coSo.chon)
    if (canXepHang) {
      const kq = luuTamVaBao('Đang có hàng đợi/mất mạng —')
      if (coKetNoiRef.current) void dongBoTatCa()
      return kq
    }

    try {
      const thongBao = await p.khiThanhCongOnline()
      p.xoaInput()
      if (banDoc) await taiBanDoc(banDoc).catch(() => undefined)
      return { thongBao }
    } catch (err) {
      if (laLoiMatKetNoi(err)) {
        capNhatKetNoi(false)
        return luuTamVaBao('Mất kết nối máy chủ —')
      }
      throw err
    }
  }

  const hangDoiCoSo = hangDoi.filter((g) => g.campus_id === coSo.chon)

  if (tab === 'xung-dot') {
    return (
      <XungDotOffline
        coSo={coSo}
        phienDongBo={phienDongBo}
        onDaXuLy={setSoXungDot}
        onQuayLai={() => {
          setTab('quay')
          void taiSoXungDot()
        }}
      />
    )
  }

  return (
    <section className="tv-man">
      <div className="tieu-de">
        <h2>Quầy mượn / trả</h2>
        <div className="tv-nhom-nut">
          <button type="button" aria-pressed={true} onClick={() => setTab('quay')}>
            Tại quầy
          </button>
          <button type="button" className="phu" aria-pressed={false} onClick={() => setTab('xung-dot')}>
            Xung đột offline {soXungDot > 0 ? `(${soXungDot})` : ''}
          </button>
          <ChonCoSo coSo={coSo} />
        </div>
      </div>

      <div className="hang" style={{ alignItems: 'center', marginBottom: '0.8rem' }}>
        {coKetNoi ? (
          <Nhan loai="tot">Trực tuyến</Nhan>
        ) : (
          <Nhan loai="xau">Mất kết nối máy chủ · Chế độ lưu tạm</Nhan>
        )}
        <span className="phu nho">
          {hangDoi.length > 0
            ? `Đang chờ đồng bộ ${hangDoi.length} giao dịch`
            : 'Không có giao dịch chờ đồng bộ'}
        </span>
        {(hangDoi.length > 0 || !coKetNoi) && (
          <button
            type="button"
            className="phu"
            disabled={dangDongBo}
            onClick={async () => {
              const ok = await kiemTraVaDongBo()
              if (!ok) {
                setTinDongBo({
                  loai: 'canh-bao',
                  noiDung: 'Máy chủ vẫn chưa kết nối được. Giao dịch tạm vẫn an toàn trên máy.',
                })
              }
            }}
          >
            {dangDongBo ? 'Đang đồng bộ…' : 'Kiểm tra & đồng bộ ngay'}
          </button>
        )}
      </div>

      {soXungDot > 0 && (
        <div className="bang-bao" role="status" data-testid="canh-bao-xung-dot">
          <strong>{soXungDot} giao dịch xung đột</strong> cần thủ thư kiểm tra và đánh dấu xử lý tại cơ sở này.
          <button type="button" className="phu" onClick={() => setTab('xung-dot')}>
            Xem danh sách xung đột
          </button>
        </div>
      )}

      {tinDongBo && (
        <p
          role={tinDongBo.loai === 'loi' ? 'alert' : 'status'}
          className={tinDongBo.loai === 'loi' ? 'loi' : tinDongBo.loai === 'xong' ? 'xong' : ''}
        >
          {tinDongBo.noiDung}
        </p>
      )}

      <div className="hai-cot">
        <div className="o">
          <h3><BookUp aria-hidden="true" /> Mượn sách</h3>
          <form
            className="hang"
            onSubmit={async (e) => {
              e.preventDefault()
              setTimTuCache(false)
              const tuKhoa = q.trim()
              const r = await tim.lam(async () => {
                if (!coKetNoiRef.current) {
                  setTimTuCache(true)
                  return timBanDocTrongCache(tuKhoa)
                }
                try {
                  const kqApi = await goi<BanDoc[]>(`/admin/readers?q=${encodeURIComponent(tuKhoa)}`)
                  luuBanDocCache(kqApi)
                  return kqApi
                } catch (err) {
                  if (laLoiMatKetNoi(err)) {
                    capNhatKetNoi(false)
                    setTimTuCache(true)
                    return timBanDocTrongCache(tuKhoa)
                  }
                  throw err
                }
              })
              if (!r) return
              if (r.length === 1) await chon(r[0])
              else setKq(r)
            }}
          >
            <input
              aria-label="Bạn đọc"
              placeholder="Mã số SV, mã thẻ, tên hoặc email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              required
            />
            <button type="submit" disabled={tim.dangChay}>
              Tìm bạn đọc
            </button>
          </form>
          <ThongBao t={tim} />
          {timTuCache && kq && (
            <p className="phu nho">
              Đang mất mạng — tìm trong danh sách đã lưu trên máy. Nếu chưa có, nhập trực tiếp mã số SV hoặc mã thẻ bên
              dưới.
            </p>
          )}
          {kq && kq.length === 0 && <p className="phu">Không tìm thấy bạn đọc.</p>}
          {kq && kq.length > 1 && (
            <ul className="ds-chon">
              {kq.map((b) => (
                <li key={b.id}>
                  <button type="button" className="phu" onClick={() => chon(b)}>
                    {b.full_name} · {b.student_code ?? b.email}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {banDoc && (
            <div className="the-ban-doc" data-testid="ban-doc">
              <div className="tieu-de">
                <div>
                  <strong>{banDoc.full_name}</strong> · {banDoc.student_code ?? '—'} · {banDoc.email}
                </div>
                <button
                  type="button"
                  className="phu"
                  onClick={() => {
                    setBanDoc(null)
                    setMaBanDocMuon('')
                    setDangMuon([])
                    setPhat([])
                  }}
                >
                  Đổi bạn đọc
                </button>
              </div>
              <div>
                {banDoc.status === 'ACTIVE' ? <Nhan loai="tot">Đang hoạt động</Nhan> : <Nhan loai="xau">Đã khóa</Nhan>}{' '}
                Đang mượn {banDoc.open_loans} · Nợ phạt {tien(Number(banDoc.unpaid_fines))}
              </div>
            </div>
          )}

          <form
            className="the-ban-doc"
            onSubmit={async (e) => {
              e.preventDefault()
              const maReader = maBanDocMuon.trim()
              const barcode = maMuon.trim()
              if (!coSo.chon || !maReader || !barcode) return

              await muon.lam(
                () =>
                  guiHoacLuuTam({
                    type: 'BORROW',
                    reader: maReader,
                    barcode,
                    xoaInput: () => setMaMuon(''),
                    khiThanhCongOnline: async () => {
                      const x = await goi<{ loan: { due_date: string }; title_name: string; barcode: string }>(
                        '/counter/loans',
                        {
                          method: 'POST',
                          body: { reader: maReader, barcode, campus_id: coSo.chon },
                        },
                      )
                      return `Đã cho mượn “${x.title_name}”, hạn trả ${ngay(x.loan.due_date)}`
                    },
                  }),
                (x) => x.thongBao,
              )
            }}
          >
            <div className="hang" style={{ marginBottom: 0 }}>
              <input
                aria-label="Mã số SV hoặc mã thẻ mượn"
                placeholder="Mã số SV hoặc mã thẻ"
                value={maBanDocMuon}
                onChange={(e) => {
                  const v = e.target.value
                  setMaBanDocMuon(v)
                  if (banDoc && v.trim() !== (banDoc.student_code ?? banDoc.email)) {
                    setBanDoc(null)
                    setDangMuon([])
                    setPhat([])
                  }
                }}
                required
              />
              <input
                aria-label="Mã vạch sách mượn"
                placeholder="Quét mã vạch"
                value={maMuon}
                onChange={(e) => setMaMuon(e.target.value)}
                required
              />
              <button type="submit" disabled={muon.dangChay || !coSo.chon}>
                Cho mượn
              </button>
            </div>
          </form>
          <ThongBao t={muon} />
        </div>

        <div className="o">
          <h3><BookDown aria-hidden="true" /> Trả sách</h3>
          <form
            className="hang"
            onSubmit={async (e) => {
              e.preventDefault()
              const barcode = maTra.trim()
              if (!coSo.chon || !barcode) return

              await tra.lam(
                () =>
                  guiHoacLuuTam({
                    type: 'RETURN',
                    reader: null,
                    barcode,
                    xoaInput: () => setMaTra(''),
                    khiThanhCongOnline: async () => {
                      const x = await goi<{ days_late: number; fine_amount: number; held_for_reservation: boolean }>(
                        '/counter/returns',
                        {
                          method: 'POST',
                          body: { barcode, campus_id: coSo.chon },
                        },
                      )
                      return [
                        'Đã nhận trả sách',
                        x.days_late > 0 ? `trễ ${x.days_late} ngày, phạt ${tien(Number(x.fine_amount))}` : 'đúng hạn',
                        x.held_for_reservation ? 'để riêng cho bạn đọc đã đặt trước' : '',
                      ]
                        .filter(Boolean)
                        .join(', ')
                    },
                  }),
                (x) => x.thongBao,
              )
            }}
          >
            <input
              aria-label="Mã vạch sách trả"
              placeholder="Quét mã vạch"
              value={maTra}
              onChange={(e) => setMaTra(e.target.value)}
              required
            />
            <button type="submit" disabled={tra.dangChay || !coSo.chon}>
              Nhận trả
            </button>
          </form>
          <ThongBao t={tra} />
        </div>
      </div>

      {hangDoi.length > 0 && (
        <div className="o" data-testid="hang-doi-offline">
          <div className="tieu-de">
            <h3>Hàng đợi giao dịch lưu tạm ({hangDoi.length})</h3>
            {hangDoiCoSo.length !== hangDoi.length && (
              <span className="phu nho">Cơ sở hiện tại: {hangDoiCoSo.length} giao dịch</span>
            )}
          </div>
          <p className="phu nho">
            Các giao dịch dưới đây đã được lưu an toàn trên máy kèm mã UUID duy nhất và sẽ tự động gửi lên theo đúng thứ
            tự khi có mạng.
          </p>
          <Bang aria-label="Hàng đợi giao dịch offline">
            <thead>
              <tr>
                <th className="so">#</th>
                <th>Thời điểm ghi</th>
                <th>Cơ sở</th>
                <th>Loại</th>
                <th>Bạn đọc</th>
                <th>Mã vạch</th>
                <th>UUID giao dịch</th>
              </tr>
            </thead>
            <tbody>
              {hangDoi.map((g, idx) => (
                <tr key={g.client_txn_id}>
                  <td className="so">{idx + 1}</td>
                  <td>{ngayGio(g.occurred_at)}</td>
                  <td>{tenCoSo(g.campus_id)}</td>
                  <td>
                    <Nhan loai={g.type === 'BORROW' ? 'cho' : 'thuong'}>
                      {g.type === 'BORROW' ? 'Mượn sách' : 'Trả sách'}
                    </Nhan>
                  </td>
                  <td>
                    {g.reader ?? '—'}
                    {g.reader_name ? <div className="nho phu">{g.reader_name}</div> : null}
                  </td>
                  <td>{g.barcode}</td>
                  <td>
                    <code className="nho tv-uuid">{g.client_txn_id}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </Bang>
        </div>
      )}

      {banDoc && (
        <>
          <h3>Sách {banDoc.full_name} đang mượn tại cơ sở này</h3>
          <Bang aria-label="Sách đang mượn">
            <thead>
              <tr>
                <th>Mã vạch</th>
                <th>Tên sách</th>
                <th>Ngày mượn</th>
                <th>Hạn trả</th>
                <th className="so">Gia hạn</th>
              </tr>
            </thead>
            <tbody>
              {dangMuon.map((l) => (
                <tr key={l.id}>
                  <td>{l.barcode}</td>
                  <td className="ten-sach">{l.title_name}</td>
                  <td>{ngay(l.borrowed_at)}</td>
                  <td>{quaHan(l.due_date) ? <Nhan loai="xau">{ngay(l.due_date)} · quá hạn</Nhan> : ngay(l.due_date)}</td>
                  <td className="so">{l.renew_count}</td>
                </tr>
              ))}
              {dangMuon.length === 0 && (
                <tr>
                  <td colSpan={5} className="phu">
                    Không có sách đang mượn.
                  </td>
                </tr>
              )}
            </tbody>
          </Bang>

          <h3>Khoản phạt chưa trả</h3>
          <p className="phu">
            Bạn đọc trả phạt trên app (MoMo/VietQR). Thủ thư không miễn phạt; cần miễn thì chuyển quản trị viên.
          </p>
          {laQuanTri && (
            <input
              aria-label="Lý do miễn phạt"
              placeholder="Lý do miễn phạt (ghi vào nhật ký, tối thiểu 3 ký tự)"
              value={lyDoMien}
              onChange={(e) => setLyDoMien(e.target.value)}
              className="rong"
            />
          )}
          <Bang aria-label="Khoản phạt">
            <thead>
              <tr>
                <th>Loại</th>
                <th>Sách</th>
                <th>Ngày ghi</th>
                <th className="so">Số tiền</th>
                {laQuanTri && <th />}
              </tr>
            </thead>
            <tbody>
              {phat.map((f) => (
                <tr key={f.id}>
                  <td>{LOAI_PHAT[f.fine_type] ?? f.fine_type}</td>
                  <td>{f.title_name ?? '—'}</td>
                  <td>{ngay(f.created_at)}</td>
                  <td className="so">{tien(Number(f.amount))}</td>
                  {laQuanTri && (
                    <td>
                      <button
                        className="phu"
                        disabled={lyDoMien.trim().length < 3}
                        onClick={async () => {
                          await tim.lam(
                            () => goi(`/admin/fines/${f.id}/waive`, { method: 'POST', body: { reason: lyDoMien } }),
                            () => 'Đã miễn khoản phạt',
                          )
                          await taiBanDoc(banDoc)
                        }}
                      >
                        Miễn phạt
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {phat.length === 0 && (
                <tr>
                  <td colSpan={laQuanTri ? 5 : 4} className="phu">
                    Không có khoản phạt chưa trả.
                  </td>
                </tr>
              )}
            </tbody>
          </Bang>
        </>
      )}
    </section>
  )
}
