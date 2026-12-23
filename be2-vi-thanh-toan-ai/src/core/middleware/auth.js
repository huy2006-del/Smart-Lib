import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AppError } from '../errors.js';
import { getClientIp, ipInCidr } from '../network.js';

export const STAFF_ROLES = Object.freeze(['LIBRARIAN', 'ADMIN', 'ACCOUNTANT', 'SUPPORT_L2']);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Chuẩn hóa JWT payload khớp 100% BE 1 (`be1-thu-vien-in-an/app/dinh_danh/domain/xac_thuc.py` & `app/core/bao_mat.py`):
 *   { sub, grp, typ: "access", role, cps: [...], nets: [...], mfa: bool, ver: int, staff_since: int }
 * Vẫn hỗ trợ fallback camelCase/snake_case để test linh hoạt.
 */
export function normalizeJwtUser(payload) {
  const id = payload.sub || payload.userId || payload.user_id || payload.id || null;
  const rawRole = payload.role || (Array.isArray(payload.roles) ? payload.roles[0] : null) || null;
  const role = rawRole ? String(rawRole).toUpperCase() : 'READER';

  const campusIds = payload.cps ?? payload.campusIds ?? payload.campus_ids ?? [];
  const networks = payload.nets ?? payload.allowedNetworks ?? payload.allowed_networks ?? [];
  const readerGroup = payload.grp ?? payload.readerGroup ?? payload.reader_group ?? 'STUDENT';
  const mfa = Boolean(payload.mfa ?? payload.mfaVerified ?? payload.mfa_verified ?? false);
  const status = String(payload.status || (payload.enabled === false ? 'LOCKED' : 'ACTIVE')).toUpperCase();
  const tokenVersion = payload.ver ?? payload.token_version ?? null;
  const staffSince = payload.staff_since ?? payload.staffSince ?? null;

  return {
    id,
    role,
    mfa,
    status,
    email: payload.email || null,
    campusIds: Array.isArray(campusIds) ? campusIds.map(String) : [],
    networks: Array.isArray(networks) ? networks.map(String) : [],
    readerGroup: String(readerGroup).toUpperCase(),
    tokenVersion: typeof tokenVersion === 'number' ? tokenVersion : null,
    staffSince: typeof staffSince === 'number' ? staffSince : null,
    isStaff: STAFF_ROLES.includes(role),
    raw: payload,
  };
}

export function createAuthMiddleware({
  jwtSecret,
  serviceToken,
  staffMfaRequired = true,
  staffRefreshTokenTtlHours = 12,
  trustedProxies = [],
}) {
  function hasValidServiceToken(req) {
    const token = req.get('x-service-token');
    return Boolean(token && safeEqual(token, serviceToken));
  }

  function parseBearerUser(req) {
    const authHeader = req.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }
    const token = authHeader.slice(7).trim();
    if (!token) return null;

    const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });

    // Khớp BE 1 bao_mat.py: nếu có claim `typ`, bắt buộc phải là "access" (chặn dùng refresh token!)
    if (decoded.typ && decoded.typ !== 'access') {
      throw new AppError(401, 'TOKEN_INVALID', 'Sai loại token (chỉ chấp nhận access token)');
    }

    const user = normalizeJwtUser(decoded);
    if (!user.id) {
      throw new AppError(401, 'TOKEN_INVALID', 'Token không chứa định danh người dùng (sub)');
    }
    if (user.status === 'LOCKED' && user.isStaff) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'Tài khoản nhân sự đã bị khóa hoặc vô hiệu hóa');
    }

    // Khớp BE 1 bao_mat.py & BR-16: Phiên nhân sự tối đa STAFF_REFRESH_TOKEN_TTL giờ (12h) kể từ staff_since
    if (user.isStaff && user.staffSince !== null) {
      const nowSec = Math.floor(Date.now() / 1000);
      const maxAgeSec = staffRefreshTokenTtlHours * 3600;
      if (nowSec < user.staffSince - 60 || nowSec - user.staffSince >= maxAgeSec) {
        throw new AppError(401, 'TOKEN_INVALID', 'Phiên nhân sự đã quá thời hạn 12 giờ, vui lòng đăng nhập lại');
      }
    }

    // Khớp BE 1 bao_mat.py: Hạn chế mạng đăng nhập của nhân sự nếu claim `nets` có dải CIDR
    if (user.isStaff && user.networks.length > 0) {
      const clientIp = getClientIp(req, trustedProxies);
      const allowed = Boolean(clientIp) && user.networks.some((cidr) => ipInCidr(clientIp, cidr));
      if (!allowed) {
        throw new AppError(403, 'FORBIDDEN', 'Tài khoản nhân sự chỉ được thao tác trong mạng cơ sở cho phép');
      }
    }

    return user;
  }

  function requireServiceToken(req, _res, next) {
    if (!hasValidServiceToken(req)) {
      return next(new AppError(401, 'SERVICE_TOKEN_INVALID', 'Thiếu hoặc sai X-Service-Token nội bộ'));
    }
    req.isInternalService = true;
    return next();
  }

  function requireAuth(req, _res, next) {
    try {
      const user = parseBearerUser(req);
      if (!user) {
        return next(new AppError(401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập (thiếu Bearer token)'));
      }
      req.user = user;
      return next();
    } catch (err) {
      if (err instanceof AppError) return next(err);
      if (err.name === 'TokenExpiredError') {
        return next(new AppError(401, 'TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn'));
      }
      return next(new AppError(401, 'TOKEN_INVALID', 'Token xác thực không hợp lệ'));
    }
  }

  function requireStaff(req, _res, next) {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập'));
    }
    if (!req.user.isStaff) {
      return next(new AppError(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho nhân sự thư viện'));
    }
    // Khớp 100% BE 1 bao_mat.py & SRS FR-01.3 / AT-14: trả 401 MFA_REQUIRED nếu nhân sự chưa qua 2FA
    if (staffMfaRequired && !req.user.mfa) {
      return next(new AppError(401, 'MFA_REQUIRED', 'Tài khoản nhân sự bắt buộc xác thực hai lớp (TOTP) trước khi thao tác'));
    }
    return next();
  }

  function requireRoles(...allowedRoles) {
    const normalized = allowedRoles.map((r) => r.toUpperCase());
    return (req, _res, next) => {
      if (!req.user) {
        return next(new AppError(401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập'));
      }
      if (!normalized.includes(req.user.role)) {
        return next(new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
      }
      return next();
    };
  }

  function requireServiceOrStaff(...allowedRoles) {
    const normalized = allowedRoles.map((r) => r.toUpperCase());
    return (req, res, next) => {
      if (hasValidServiceToken(req)) {
        req.isInternalService = true;
        return next();
      }
      return requireAuth(req, res, (authErr) => {
        if (authErr) return next(authErr);
        return requireStaff(req, res, (staffErr) => {
          if (staffErr) return next(staffErr);
          if (normalized.length > 0 && !normalized.includes(req.user.role)) {
            return next(new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
          }
          return next();
        });
      });
    };
  }

  return {
    requireServiceToken,
    requireAuth,
    requireStaff,
    requireRoles,
    requireServiceOrStaff,
  };
}
