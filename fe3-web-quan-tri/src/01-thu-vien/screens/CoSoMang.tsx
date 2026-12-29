import { Bang } from '../../chung/Bang'
import { useState } from 'react'
import { goi } from '../../chung/api'
import { type CoSo, ThongBao, useCoSo, useThaoTac } from '../../chung/dung-chung'
import '../components/thu-vien.css'

/** Cơ sở và dải IP Wi-Fi riêng (chốt 16/12): app tự nhận cơ sở theo dải IP, ngoài dải thì không tự mượn được. */
export function CoSoMang() {
  const coSo = useCoSo()
  const t = useThaoTac()
  const [moi, setMoi] = useState({ code: '', name: '', is_pilot: false })

  return (
    <section className="tv-man">
      <h2>Cơ sở và Wi-Fi</h2>
      <p className="phu">
        Mỗi cơ sở một dải IP Wi-Fi riêng, viết dạng CIDR như 10.1.0.0/16, cách nhau bởi dấu phẩy. Bạn đọc ở trong dải nào
        thì app tự điền cơ sở đó.
      </p>
      <ThongBao t={t} />
      <Bang aria-label="Cơ sở">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Tên</th>
            <th>Pilot</th>
            <th>Dải IP Wi-Fi</th>
          </tr>
        </thead>
        <tbody>
          {coSo.ds.map((c) => (
            <DongCoSo key={c.id} c={c} t={t} onDoi={coSo.taiLai} />
          ))}
        </tbody>
      </Bang>

      <form
        className="hang"
        aria-label="Thêm cơ sở"
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await t.lam(
            () => goi('/admin/campuses', { method: 'POST', body: moi }),
            () => `Đã thêm cơ sở ${moi.name}`,
          )
          if (r) {
            setMoi({ code: '', name: '', is_pilot: false })
            await coSo.taiLai()
          }
        }}
      >
        <input
          aria-label="Mã cơ sở"
          placeholder="Mã, ví dụ CS3"
          value={moi.code}
          onChange={(e) => setMoi({ ...moi, code: e.target.value })}
          required
        />
        <input
          aria-label="Tên cơ sở"
          placeholder="Tên cơ sở"
          value={moi.name}
          onChange={(e) => setMoi({ ...moi, name: e.target.value })}
          required
        />
        <label className="chon">
          <input type="checkbox" checked={moi.is_pilot} onChange={(e) => setMoi({ ...moi, is_pilot: e.target.checked })} />
          Pilot
        </label>
        <button type="submit">Thêm cơ sở</button>
      </form>
    </section>
  )
}

function DongCoSo({ c, t, onDoi }: { c: CoSo; t: ReturnType<typeof useThaoTac>; onDoi: () => Promise<void> }) {
  const goc = (c.self_service_networks ?? []).join(', ')
  const [mang, setMang] = useState(goc)
  return (
    <tr>
      <td>{c.code}</td>
      <td>{c.name}</td>
      <td>{c.is_pilot ? 'Có' : ''}</td>
      <td>
        <form
          className="gon tv-form-gon-rong"
          onSubmit={async (e) => {
            e.preventDefault()
            const cidrs = mang
              .split(/[\s,]+/)
              .map((x) => x.trim())
              .filter(Boolean)
            const r = await t.lam(
              () => goi(`/admin/campuses/${c.id}/networks`, { method: 'PUT', body: { cidrs } }),
              () => `Đã lưu dải IP của ${c.name}`,
            )
            if (r) await onDoi()
          }}
        >
          <input aria-label={`Dải IP của ${c.code}`} value={mang} onChange={(e) => setMang(e.target.value)} />
          {mang !== goc && <button type="submit">Lưu</button>}
        </form>
      </td>
    </tr>
  )
}
