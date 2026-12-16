import { Db } from './db';
import { AppError } from './loi';
import { ipTrongCidr } from './xac-thuc/nguoi-dung';

/**
 * Mỗi cơ sở có một dải IP Wi-Fi thư viện riêng (bảng campus.self_service_networks).
 * - Tự mượn, tự trả, nhả lệnh in chỉ nhận từ mạng thư viện (chặn quét mã vạch trên ảnh chụp, quét QR máy in từ xa).
 * - App không cần chọn cơ sở: BE 1 nhận ra cơ sở từ IP và tự điền (BRD v1.1 mục 4.2).
 * Cơ sở có danh sách rỗng = chưa giới hạn (dùng khi dev).
 */
export interface CoSoTheoMang {
  id: string;
  code: string;
  name: string;
}

function chuanIp(ip: string) {
  return (ip ?? '').replace(/^::ffff:/, '');
}

/** Cơ sở có dải Wi-Fi chứa IP này, hoặc null nếu IP không thuộc thư viện nào */
export async function timCoSoTheoIp(db: Db, ip: string): Promise<CoSoTheoMang | null> {
  const rows = await db.many<{ id: string; code: string; name: string; self_service_networks: string[] }>(
    `SELECT id, code, name, self_service_networks FROM campus WHERE jsonb_array_length(self_service_networks) > 0 ORDER BY code`,
  );
  const a = chuanIp(ip);
  const hit = rows.find((c) => c.self_service_networks.some((n) => ipTrongCidr(a, n)));
  return hit ? { id: hit.id, code: hit.code, name: hit.name } : null;
}

export async function kiemTraMangThuVien(db: Db, campusId: string, ip: string) {
  const c = await db.one<{ self_service_networks: string[] }>('SELECT self_service_networks FROM campus WHERE id = $1', [campusId]);
  if (!c) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy cơ sở');
  const nets = c.self_service_networks ?? [];
  if (nets.length && !nets.some((n) => ipTrongCidr(chuanIp(ip), n))) {
    throw new AppError(403, 'OUTSIDE_LIBRARY_NETWORK', 'Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này');
  }
}

/**
 * Xác định cơ sở cho thao tác tự phục vụ:
 * 1. IP thuộc dải Wi-Fi của cơ sở nào thì lấy cơ sở đó (bỏ qua campus_id app gửi lên).
 * 2. Không khớp dải nào: nếu app gửi campus_id và cơ sở đó chưa cấu hình dải (dev) thì dùng nó.
 * 3. Còn lại: 403 OUTSIDE_LIBRARY_NETWORK, hoặc 400 CAMPUS_REQUIRED khi chưa cơ sở nào cấu hình dải.
 */
export async function xacDinhCoSo(db: Db, ip: string, campusId?: string | null): Promise<string> {
  const hit = await timCoSoTheoIp(db, ip);
  if (hit) return hit.id;
  if (campusId) {
    await kiemTraMangThuVien(db, campusId, ip);
    return campusId;
  }
  const n = await db.one<{ n: string }>(`SELECT count(*) AS n FROM campus WHERE jsonb_array_length(self_service_networks) > 0`);
  if (+(n?.n ?? 0) > 0) throw new AppError(403, 'OUTSIDE_LIBRARY_NETWORK', 'Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này');
  throw new AppError(400, 'CAMPUS_REQUIRED', 'Chưa cấu hình Wi-Fi thư viện, hãy chọn cơ sở');
}

/** Kiểm tra danh sách CIDR hợp lệ (IPv4) và không trùng dải của cơ sở khác */
export function kiemTraDanhSachCidr(cidrs: string[], cacCoSoKhac: { code: string; nets: string[] }[]) {
  const re = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/(\d|[12]\d|3[0-2]))?$/;
  for (const c of cidrs) {
    const m = re.exec(c);
    if (!m || m.slice(1, 5).some((x) => +x > 255)) throw new AppError(400, 'INVALID_CIDR', `Dải IP không hợp lệ: ${c}`, { cidr: c });
  }
  const dau = (c: string) => c.split('/')[0];
  for (const c of cidrs) {
    for (const k of cacCoSoKhac) {
      for (const n of k.nets) {
        if (ipTrongCidr(dau(c), n) || ipTrongCidr(dau(n), c)) {
          throw new AppError(409, 'NETWORK_OVERLAP', `Dải ${c} trùng với dải ${n} của cơ sở ${k.code}`, { cidr: c, campus: k.code });
        }
      }
    }
  }
}
