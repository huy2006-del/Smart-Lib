import net from 'node:net';

/**
 * Chuẩn hóa địa chỉ IP (gỡ tiền tố ::ffff: của IPv4-mapped IPv6).
 */
export function normalizeIp(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let ip = raw.trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Gỡ zone id IPv6 nếu có (vd: fe80::1%eth0)
  const pct = ip.indexOf('%');
  if (pct !== -1) ip = ip.slice(0, pct);
  return net.isIP(ip) ? ip : '';
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/**
 * Kiểm tra IP có nằm trong dải CIDR (hỗ trợ IPv4 CIDR và khớp chính xác IPv6).
 */
export function ipInCidr(rawIp, rawCidr) {
  const ip = normalizeIp(rawIp);
  if (!ip || !rawCidr || typeof rawCidr !== 'string') return false;

  const [netPartRaw, prefixRaw] = rawCidr.trim().split('/');
  const netPart = normalizeIp(netPartRaw);
  if (!netPart) return false;

  const ipVer = net.isIP(ip);
  const netVer = net.isIP(netPart);
  if (ipVer !== netVer) return false;

  if (ipVer === 4) {
    const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    const ipInt = ipv4ToInt(ip);
    const netInt = ipv4ToInt(netPart);
    if (ipInt === null || netInt === null) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }

  // IPv6 đơn giản: hỗ trợ /128 hoặc so khớp trực tiếp (đủ cho ::1/128)
  const prefix = prefixRaw === undefined ? 128 : Number(prefixRaw);
  if (prefix === 128) return ip.toLowerCase() === netPart.toLowerCase();
  if (prefix === 0) return true;
  return false;
}

/**
 * Lấy IP thật của client dựa theo danh sách TRUSTED_PROXIES (khớp logic ip_client trong BE 1 bao_mat.py).
 */
export function getClientIp(req, trustedProxies = []) {
  const peer = normalizeIp(req.socket?.remoteAddress || req.ip || '');
  const isTrusted = (ip) => Boolean(ip) && trustedProxies.some((cidr) => ipInCidr(ip, cidr));

  if (!isTrusted(peer)) {
    return peer;
  }
  const xff = req.get('x-forwarded-for');
  if (xff) {
    const hops = xff.split(',').map((s) => normalizeIp(s)).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      if (!isTrusted(hops[i])) {
        return hops[i];
      }
    }
  }
  return peer;
}
