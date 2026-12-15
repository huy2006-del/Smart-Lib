import { Db } from './db';
import { AppError } from './loi';
import { ipTrongCidr } from './xac-thuc/nguoi-dung';

/**
 * Tự mượn bằng app và nhả lệnh in chỉ nhận từ mạng của thư viện (BRD v1.1, mục 4.2 và 5.1):
 * chặn việc quét mã vạch trên ảnh chụp hoặc quét QR máy in từ xa.
 * Dải IP lấy từ campus.self_service_networks (IP công khai của Wi-Fi thư viện). Rỗng = không giới hạn.
 */
export async function kiemTraMangThuVien(db: Db, campusId: string, ip: string) {
  const c = await db.one<{ self_service_networks: string[] }>('SELECT self_service_networks FROM campus WHERE id = $1', [campusId]);
  if (!c) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy cơ sở');
  const nets = c.self_service_networks ?? [];
  if (nets.length && !nets.some((n) => ipTrongCidr(ip ?? '', n))) {
    throw new AppError(403, 'OUTSIDE_LIBRARY_NETWORK', 'Hãy kết nối Wi-Fi của thư viện để thực hiện thao tác này');
  }
}
