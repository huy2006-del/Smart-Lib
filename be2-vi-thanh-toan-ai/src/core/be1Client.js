import { AppError } from './errors.js';
import { logger } from './logger.js';

/**
 * Client gọi nội bộ BE 2 -> BE 1 (khớp 100% 8 endpoint `/internal/*` thật trong BE 1 Python FastAPI).
 * Xem: be1-thu-vien-in-an/app/{in_an,thu_vien,may_in_su_co}/api/routes.py
 */
export function createBe1Client({ baseUrl, serviceToken, timeoutMs = 5000 }) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  async function request(method, path, { body, headers = {}, idempotencyKey, requestId } = {}) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
      throw new AppError(400, 'INVALID_INTERNAL_PATH', 'Đường dẫn nội bộ BE 1 không hợp lệ');
    }

    const reqHeaders = {
      'x-service-token': serviceToken,
      accept: 'application/json',
      ...headers,
    };
    if (idempotencyKey) reqHeaders['idempotency-key'] = idempotencyKey;
    if (requestId) reqHeaders['x-request-id'] = requestId;
    if (body !== undefined) reqHeaders['content-type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${normalizedBase}${path}`, {
        method,
        headers: reqHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      let data = {};
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { raw: text };
        }
      }

      if (!res.ok) {
        throw new AppError(
          res.status,
          data.code || 'BE1_ERROR',
          data.message || `BE 1 trả lỗi HTTP ${res.status}`,
          data.details
        );
      }
      return data;
    } catch (err) {
      if (err instanceof AppError) throw err;
      const reason = err.name === 'AbortError' ? `timeout sau ${timeoutMs}ms` : err.message;
      logger.warn({ method, path, requestId, reason }, 'Không gọi được BE 1');
      throw new AppError(503, 'BE1_UNAVAILABLE', `Không kết nối được BE 1: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** 1. Lấy nhóm & trạng thái người dùng (GET /internal/users/{id}) */
    getUserInternal(userId, opts = {}) {
      return request('GET', `/internal/users/${encodeURIComponent(userId)}`, opts);
    },

    /** 2. Tra cứu chi tiết lệnh in (không có nội dung file) (GET /internal/print-jobs/{id}) */
    getPrintJobInternal(jobIdOrCode, opts = {}) {
      return request('GET', `/internal/print-jobs/${encodeURIComponent(jobIdOrCode)}`, opts);
    },

    /** 3. SQ-05: Báo BE 1 đã thu tiền lệnh in (POST /internal/payments/print-jobs/{id}/succeeded) */
    notifyPrintJobPaymentSucceeded(jobId, { paymentRef, amount }, opts = {}) {
      return request('POST', `/internal/payments/print-jobs/${encodeURIComponent(jobId)}/succeeded`, {
        ...opts,
        body: { payment_ref: paymentRef, amount },
      });
    },

    /** 4. SQ-05: Báo BE 1 thanh toán lệnh in thất bại/hủy (POST /internal/payments/print-jobs/{id}/failed) */
    notifyPrintJobPaymentFailed(jobId, { paymentRef }, opts = {}) {
      return request('POST', `/internal/payments/print-jobs/${encodeURIComponent(jobId)}/failed`, {
        ...opts,
        body: { payment_ref: paymentRef },
      });
    },

    /** 5. SQ-05/SQ-11: Báo BE 1 đã thu tiền phạt (POST /internal/payments/fines/{id}/succeeded) */
    notifyFinePaymentSucceeded(fineId, { paymentRef, amount }, opts = {}) {
      return request('POST', `/internal/payments/fines/${encodeURIComponent(fineId)}/succeeded`, {
        ...opts,
        body: { payment_ref: paymentRef, amount },
      });
    },

    /** 6. SQ-07: Xem trước điều kiện hoàn tiền lệnh in (GET /internal/print-jobs/{id}/refund-check) */
    checkPrintJobRefund(jobId, { requestedBy, amount }, opts = {}) {
      const qs = new URLSearchParams({ requested_by: requestedBy });
      if (amount !== undefined && amount !== null) qs.set('amount', String(amount));
      return request('GET', `/internal/print-jobs/${encodeURIComponent(jobId)}/refund-check?${qs.toString()}`, opts);
    },

    /** 7. SQ-07: Ghi nhận hoàn tiền in lỗi & hoàn tờ miễn phí (POST /internal/print-jobs/{id}/refunds) */
    recordPrintJobRefund(jobId, { amount = null, reason, requestedBy, approvedBy = null }, opts = {}) {
      return request('POST', `/internal/print-jobs/${encodeURIComponent(jobId)}/refunds`, {
        ...opts,
        body: {
          amount,
          reason,
          requested_by: requestedBy,
          approved_by: approvedBy,
        },
      });
    },

    /** 8. SQ-04: Chuyển sự kiện in từ Agent về BE 1 (POST /internal/print-jobs/events) */
    sendPrinterEvents(events, opts = {}) {
      return request('POST', '/internal/print-jobs/events', {
        ...opts,
        body: { events },
      });
    },

    /** Callback tổng quát sang BE 1 khi duyệt approval_request (chặn SSRF: chỉ cho phép /internal/*) */
    postInternalCallback(callbackPath, payload, { idempotencyKey, requestId } = {}) {
      if (!callbackPath.startsWith('/internal/')) {
        throw new AppError(400, 'INVALID_CALLBACK_PATH', 'Callback BE 1 bắt buộc bắt đầu bằng /internal/');
      }
      return request('POST', callbackPath, { body: payload, idempotencyKey, requestId });
    },

    request,
  };
}
