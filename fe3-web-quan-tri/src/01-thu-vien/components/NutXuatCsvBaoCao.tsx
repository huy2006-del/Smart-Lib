import { Download } from 'lucide-react'

export interface DuLieuBaoCaoCsv {
  loans: number
  returns: number
  app_loans: number
  overdue_now: number
  app_loan_rate_pct: number
  daily: { date: string; loans: number }[]
  top_titles: { id: string; name: string; loans: number }[]
  fines: { unpaid: number; paid: number; waived: number }
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value)
  const anToan = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  if (/[",\r\n]/.test(anToan)) {
    return `"${anToan.replace(/"/g, '""')}"`
  }
  return anToan
}

function taoHangCsv(cols: (string | number | null | undefined)[]): string {
  return cols.map(escapeCsvCell).join(',')
}

export function taoNoiDungCsvBaoCao(
  bc: DuLieuBaoCaoCsv,
  thongTin: { tenCoSo: string; tu: string; den: string },
): string {
  const hang: string[] = [
    taoHangCsv(['BÁO CÁO THƯ VIỆN']),
    taoHangCsv(['Cơ sở', thongTin.tenCoSo || 'Toàn hệ thống']),
    taoHangCsv(['Từ ngày', thongTin.tu, 'Đến ngày', thongTin.den]),
    '',
    taoHangCsv(['TỔNG HỢP', 'Giá trị']),
    taoHangCsv(['Lượt mượn', bc.loans]),
    taoHangCsv(['Lượt trả', bc.returns]),
    taoHangCsv(['Mượn qua app', bc.app_loans]),
    taoHangCsv(['Tỷ lệ mượn qua app (%)', bc.app_loan_rate_pct]),
    taoHangCsv(['Đang quá hạn', bc.overdue_now]),
    taoHangCsv(['Phạt chưa thu (đ)', Number(bc.fines.unpaid)]),
    taoHangCsv(['Phạt đã thu (đ)', Number(bc.fines.paid)]),
    taoHangCsv(['Phạt đã miễn (đ)', Number(bc.fines.waived)]),
    '',
    taoHangCsv(['MƯỢN THEO NGÀY', 'Lượt mượn']),
    ...bc.daily.map((d) => taoHangCsv([d.date, d.loans])),
    '',
    taoHangCsv(['SÁCH ĐƯỢC MƯỢN NHIỀU', 'Lượt']),
    ...bc.top_titles.map((t) => taoHangCsv([t.name, t.loans])),
  ]
  return `\uFEFF${hang.join('\r\n')}`
}

export function NutXuatCsvBaoCao({
  bc,
  tenCoSo,
  tu,
  den,
}: {
  bc: DuLieuBaoCaoCsv | null
  tenCoSo: string
  tu: string
  den: string
}) {
  function taiXuong() {
    if (!bc) return
    const noiDung = taoNoiDungCsvBaoCao(bc, { tenCoSo, tu, den })
    const blob = new Blob([noiDung], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `bao-cao-thu-vien-${tu}-${den}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <button type="button" className="phu" onClick={taiXuong} disabled={!bc}>
      <Download size={16} aria-hidden="true" />
      Xuất CSV
    </button>
  )
}
