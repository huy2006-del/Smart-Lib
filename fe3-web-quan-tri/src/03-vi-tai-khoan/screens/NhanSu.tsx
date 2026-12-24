import { Bang } from '../../chung/Bang'
import { useCallback, useEffect, useState } from 'react'
import type { BanDoc } from '../../01-thu-vien/screens/QuayMuonTra'
import { goi } from '../../chung/api'
import { Nhan, ThongBao, useCoSo, useThaoTac } from '../../chung/dung-chung'

interface NhanVien {
  user_id: string
  email: string
  full_name: string
  role: string
  mfa_required: boolean
  mfa_enrolled: boolean
  allowed_networks: string[]
  campus_ids: string[]
}

export const VAI_TRO: Record<string, string> = {
  LIBRARIAN: 'Thủ thư',
  ADMIN: 'Quản trị viên',
  ACCOUNTANT: 'Kế toán',
  SUPPORT_L2: 'Hỗ trợ kỹ thuật',
}

interface Sua {
  user_id: string
  ten: string
  role: string
  campus_ids: string[]
  mang: string
}

/** UC-47 Nhân sự: gán vai trò, cơ sở phụ trách, mạng được phép; thu hồi quyền; đặt lại 2FA khi mất điện thoại. */
export function NhanSu({ toi }: { toi: string }) {
  const coSo = useCoSo()
  const t = useThaoTac()
  const [ds, setDs] = useState<NhanVien[]>([])
  const [sua, setSua] = useState<Sua | null>(null)
  const [timTk, setTimTk] = useState('')

  const taiLai = useCallback(async () => {
    const r = await t.lam(() => goi<NhanVien[]>('/admin/staff'))
    if (r) setDs(r)
  }, [t.lam])

  useEffect(() => {
    taiLai()
  }, [taiLai])

  const moSua = (n: NhanVien) =>
    setSua({
      user_id: n.user_id,
      ten: `${n.full_name} · ${n.email}`,
      role: n.role,
      campus_ids: n.campus_ids,
      mang: n.allowed_networks.join(', '),
    })

  return (
    <section>
      <h2>Nhân sự</h2>
      <form
        className="hang"
        onSubmit={async (e) => {
          e.preventDefault()
          const r = await t.lam(() => goi<BanDoc[]>(`/admin/readers?q=${encodeURIComponent(timTk.trim())}`))
          if (!r) return
          const u = r.find((x) => x.email.toLowerCase() === timTk.trim().toLowerCase()) ?? r[0]
          if (!u) return t.lam(() => Promise.reject(new Error('Không tìm thấy tài khoản. Người này cần đăng nhập một lần.')))
          const da = ds.find((x) => x.user_id === u.id)
          if (da) moSua(da)
          else setSua({ user_id: u.id, ten: `${u.full_name} · ${u.email}`, role: 'LIBRARIAN', campus_ids: [], mang: '' })
        }}
      >
        <input
          aria-label="Email tài khoản cần cấp quyền"
          placeholder="Email trường của người cần cấp quyền"
          value={timTk}
          onChange={(e) => setTimTk(e.target.value)}
          required
        />
        <button type="submit">Cấp quyền nhân sự</button>
      </form>
      <ThongBao t={t} />

      {sua && (
        <form
          className="o luoi-form"
          aria-label="Quyền nhân sự"
          onSubmit={async (e) => {
            e.preventDefault()
            const mang = sua.mang
              .split(/[\s,]+/)
              .map((x) => x.trim())
              .filter(Boolean)
            const r = await t.lam(
              () =>
                goi(`/admin/staff/${sua.user_id}`, {
                  method: 'PUT',
                  body: { role: sua.role, campus_ids: sua.campus_ids, allowed_networks: mang.length ? mang : null },
                }),
              () => `Đã lưu quyền cho ${sua.ten}`,
            )
            if (r) {
              setSua(null)
              await taiLai()
            }
          }}
        >
          <strong className="ca-hang">{sua.ten}</strong>
          <label>
            Vai trò
            <select value={sua.role} onChange={(e) => setSua({ ...sua, role: e.target.value })}>
              {Object.entries(VAI_TRO).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Cơ sở phụ trách</legend>
            {coSo.ds.map((c) => (
              <label key={c.id} className="chon">
                <input
                  type="checkbox"
                  checked={sua.campus_ids.includes(c.id)}
                  onChange={(e) =>
                    setSua({
                      ...sua,
                      campus_ids: e.target.checked
                        ? [...sua.campus_ids, c.id]
                        : sua.campus_ids.filter((x) => x !== c.id),
                    })
                  }
                />
                {c.name}
              </label>
            ))}
          </fieldset>
          <label>
            Mạng được phép (CIDR, để trống là mọi mạng)
            <input value={sua.mang} onChange={(e) => setSua({ ...sua, mang: e.target.value })} />
          </label>
          <div className="hang">
            <button type="submit">Lưu quyền</button>
            <button type="button" className="phu" onClick={() => setSua(null)}>
              Hủy
            </button>
          </div>
        </form>
      )}

      <Bang aria-label="Nhân sự">
        <thead>
          <tr>
            <th>Họ tên</th>
            <th>Email</th>
            <th>Vai trò</th>
            <th>Cơ sở</th>
            <th>2FA</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ds.map((n) => (
            <tr key={n.user_id}>
              <td>{n.full_name}</td>
              <td>{n.email}</td>
              <td>{VAI_TRO[n.role] ?? n.role}</td>
              <td>{n.campus_ids.map((c) => coSo.ten(c)).join(', ') || '—'}</td>
              <td>{n.mfa_enrolled ? <Nhan loai="tot">Đã bật</Nhan> : <Nhan loai="cho">Chưa cài</Nhan>}</td>
              <td className="nut">
                <button className="phu" onClick={() => moSua(n)}>
                  Sửa
                </button>
                {n.mfa_enrolled && (
                  <button
                    className="phu"
                    onClick={async () => {
                      const r = await t.lam(
                        () => goi(`/admin/staff/${n.user_id}/mfa`, { method: 'DELETE' }),
                        () => `Đã đặt lại 2FA cho ${n.full_name}. Lần đăng nhập tới sẽ cài lại.`,
                      )
                      if (r) await taiLai()
                    }}
                  >
                    Đặt lại 2FA
                  </button>
                )}
                {n.user_id !== toi && (
                  <button
                    className="phu"
                    onClick={async () => {
                      const r = await t.lam(
                        () => goi(`/admin/staff/${n.user_id}`, { method: 'DELETE' }),
                        () => `Đã thu hồi quyền của ${n.full_name}`,
                      )
                      if (r) await taiLai()
                    }}
                  >
                    Thu hồi
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Bang>
    </section>
  )
}
