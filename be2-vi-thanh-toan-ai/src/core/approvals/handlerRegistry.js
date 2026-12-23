/**
 * Registry cho phép TV2/TV3/TV4 đăng ký handler xử lý khi `approval_request` được APPROVED
 * mà KHÔNG phải sửa code của TV1 (chống conflict Git).
 */

const handlers = new Map();

export function registerApprovalHandler(actionType, handler) {
  if (typeof actionType !== 'string' || !actionType.trim()) {
    throw new Error('actionType khi đăng ký approval handler không hợp lệ');
  }
  if (typeof handler !== 'function') {
    throw new Error(`Handler cho ${actionType} phải là function`);
  }
  handlers.set(actionType.trim().toUpperCase(), handler);
}

export function getApprovalHandler(actionType) {
  if (!actionType) return null;
  return handlers.get(String(actionType).trim().toUpperCase()) || null;
}

export function listRegisteredApprovalActions() {
  return Array.from(handlers.keys());
}
