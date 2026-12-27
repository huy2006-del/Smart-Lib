import crypto from 'node:crypto';
import { withTransaction } from '../../core/db.js';
import { AppError } from '../../core/errors.js';
import { checkIdempotency, saveIdempotency } from '../../core/idempotency.js';
import { logger } from '../../core/logger.js';
import { createSandboxGateway } from './providers/sandboxGateway.js';

const DEFAULT_TTL_MINUTES = 15;

export class PaymentService {
  constructor({
    paymentRepo,
    gateway = createSandboxGateway(),
    be1Client,
    auditService,
    config = {},
    runInTx = withTransaction,
    ttlMinutes = DEFAULT_TTL_MINUTES,
  }) {
    this.paymentRepo = paymentRepo;
    this.gateway = gateway;
    this.be1Client = be1Client;
    this.auditService = auditService;
    this.config = config;
    this.runInTx = runInTx;
    this.ttlMinutes = ttlMinutes;
  }

  async createPayment(input, { idempotencyKey, requestId = null, ip = null } = {}) {
    const scope = 'POST:/payments';
    const canonicalPayload = {
      userId: input.userId,
      refType: input.refType,
      refId: input.refId,
      amount: Number(input.amount),
      provider: input.provider ?? null,
      description: input.description ?? '',
    };

    return this.runInTx(async (client) => {
      if (idempotencyKey && typeof client?.query === 'function') {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${scope}:${idempotencyKey}`]);
      }

      const idem = await checkIdempotency(client, {
        scope,
        key: idempotencyKey,
        payload: canonicalPayload,
      });
      if (idem.hit) {
        return { statusCode: idem.statusCode, body: idem.body, replayed: true };
      }

      const jobId = input.refType === 'PRINT_JOB' ? input.refId : null;
      const fineId = input.refType === 'FINE' ? input.refId : null;

      const existingSuccess = await this.paymentRepo.findSuccessByTarget({ jobId, fineId }, client);
      if (existingSuccess) {
        throw new AppError(409, 'PAYMENT_ALREADY_SUCCEEDED', 'Đối tượng này đã được thanh toán thành công');
      }

      const existingPending = await this.paymentRepo.findPendingByTargetForUpdate({ jobId, fineId }, client);
      if (existingPending) {
        const isExpired = existingPending.expiresAt && new Date(existingPending.expiresAt).getTime() <= Date.now();
        if (!isExpired) {
          throw new AppError(409, 'PAYMENT_PENDING_EXISTS', 'Đã có giao dịch đang chờ thanh toán', {
            paymentRef: existingPending.id,
            expiresAt: existingPending.expiresAt,
          });
        }
        await this.paymentRepo.expirePaymentById(existingPending.id, client);
      }

      const provider = input.provider || 'MOMO';
      const paymentId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + this.ttlMinutes * 60 * 1000);
      const intent = this.gateway.createPaymentIntent({
        paymentId,
        amount: input.amount,
        provider,
        description: input.description || '',
        expiresAt,
      });

      const created = await this.paymentRepo.insertPayment(
        {
          id: paymentId,
          userId: input.userId,
          jobId,
          fineId,
          provider: intent.provider,
          amount: input.amount,
          status: 'PENDING',
          idempotencyKey,
          providerRef: intent.providerRef,
          be1PaymentRef: paymentId,
          parentPaymentId: null,
          payUrl: intent.payUrl,
          qrContent: intent.qrContent,
          expiresAt,
          description: input.description || '',
          providerPayload: intent.providerPayload,
        },
        client
      );

      const responseBody = {
        paymentRef: created.id,
        payUrl: created.payUrl,
        qrContent: created.qrContent,
        expiresAt: created.expiresAt,
      };

      await saveIdempotency(client, {
        scope,
        key: idempotencyKey,
        requestHash: idem.requestHash,
        statusCode: 201,
        body: responseBody,
      });

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: input.userId,
            action: 'PAYMENT_CREATED',
            targetType: input.refType,
            targetId: input.refId,
            after: { paymentId: created.id, provider: created.provider, amount: created.amount },
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return { statusCode: 201, body: responseBody, replayed: false };
    });
  }

  async retryPayment(paymentRef, input = {}, { user = null, isInternalService = false, idempotencyKey, requestId = null, ip = null } = {}) {
    const scope = 'POST:/payments/retry';
    const canonicalPayload = {
      paymentRef,
      provider: input.provider ?? null,
    };

    return this.runInTx(async (client) => {
      if (idempotencyKey && typeof client?.query === 'function') {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${scope}:${idempotencyKey}`]);
      }

      const target =
        (await this.paymentRepo.findAttemptByRefForUpdate(paymentRef, client)) ||
        (await this.paymentRepo.findByRefForUpdate(paymentRef, client));
      if (!target) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán');
      }

      if (!isInternalService) {
        const isOwner = user && target.userId && user.id === target.userId;
        const isAllowedStaff = user && user.isStaff && ['ADMIN', 'LIBRARIAN'].includes(user.role);
        if (!isOwner && !isAllowedStaff) {
          throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thanh toán lại giao dịch này');
        }
      }

      const idem = await checkIdempotency(client, {
        scope,
        key: idempotencyKey,
        payload: canonicalPayload,
      });
      if (idem.hit) {
        return { statusCode: idem.statusCode, body: idem.body, replayed: true };
      }

      if (target.status === 'SUCCESS') {
        throw new AppError(409, 'PAYMENT_ALREADY_SUCCEEDED', 'Giao dịch đã thanh toán thành công, không thể thử lại');
      }

      if (target.jobId || target.fineId) {
        const existingSuccess = await this.paymentRepo.findSuccessByTarget(
          { jobId: target.jobId, fineId: target.fineId },
          client
        );
        if (existingSuccess) {
          throw new AppError(409, 'PAYMENT_ALREADY_SUCCEEDED', 'Đối tượng này đã thanh toán thành công, không thể thử lại');
        }
        await this.paymentRepo.expirePendingByTarget({ jobId: target.jobId, fineId: target.fineId }, client);
      } else if (target.status === 'PENDING') {
        await this.paymentRepo.expirePaymentById(target.id, client);
      }

      const be1PaymentRef = target.be1PaymentRef || target.id;
      const provider = input.provider || target.provider;
      const newId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + this.ttlMinutes * 60 * 1000);
      const intent = this.gateway.createPaymentIntent({
        paymentId: newId,
        amount: target.amount,
        provider,
        description: target.description || '',
        expiresAt,
      });

      const created = await this.paymentRepo.insertPayment(
        {
          id: newId,
          userId: target.userId,
          jobId: target.jobId,
          fineId: target.fineId,
          provider: intent.provider,
          amount: target.amount,
          status: 'PENDING',
          idempotencyKey: `retry:${newId}`,
          providerRef: intent.providerRef,
          be1PaymentRef,
          parentPaymentId: target.id,
          payUrl: intent.payUrl,
          qrContent: intent.qrContent,
          expiresAt,
          description: target.description || '',
          providerPayload: intent.providerPayload,
        },
        client
      );

      const attempt = await this.paymentRepo.countAttemptsByTarget(
        { jobId: target.jobId, fineId: target.fineId },
        client
      );

      const responseBody = {
        paymentRef: created.id,
        be1PaymentRef,
        payUrl: created.payUrl,
        qrContent: created.qrContent,
        expiresAt: created.expiresAt,
        attempt,
      };

      await saveIdempotency(client, {
        scope,
        key: idempotencyKey,
        requestHash: idem.requestHash,
        statusCode: 201,
        body: responseBody,
      });

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: user?.id ?? target.userId ?? null,
            action: 'PAYMENT_RETRIED',
            targetType: 'PAYMENT',
            targetId: created.id,
            before: { parentPaymentId: target.id, previousStatus: target.status },
            after: { paymentId: created.id, be1PaymentRef, provider: created.provider, attempt },
            ip,
          },
          { defaultSource: 'BE2', requestId, client }
        );
      }

      return { statusCode: 201, body: responseBody, replayed: false };
    });
  }

  async listPayments(filters, { user = null, isInternalService = false } = {}) {
    const queryFilters = { ...filters };
    if (!isInternalService && (!user || !user.isStaff)) {
      if (!user?.id) {
        throw new AppError(401, 'UNAUTHORIZED', 'Yêu cầu đăng nhập');
      }
      queryFilters.userId = user.id;
    }
    return this.paymentRepo.list(queryFilters);
  }

  async getPayment(paymentRef, { user = null, isInternalService = false } = {}) {
    const payment = await this.paymentRepo.findByRef(paymentRef);
    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán');
    }
    if (!isInternalService && (!user || !user.isStaff)) {
      if (!user?.id || payment.userId !== user.id) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem giao dịch này');
      }
    }
    return payment;
  }

  async handleWebhook(provider, payload, signature, { requestId = null, ip = null } = {}) {
    const normalizedProvider = String(provider).toUpperCase();
    const eventKey = payload.eventKey || payload.eventId;
    const lookupRef = payload.paymentRef || payload.providerRef;

    const sigOk = this.gateway.verifyWebhookSignature(normalizedProvider, payload, signature);
    if (!sigOk) {
      let knownPayment = null;
      try {
        knownPayment = await this.paymentRepo.findAttemptByRef(lookupRef);
        if (knownPayment) {
          await this.paymentRepo.insertNotification({
            paymentId: knownPayment.id,
            eventKey: `invalid:${eventKey}:${crypto.randomUUID()}`,
            verified: false,
          });
        }
      } catch (err) {
        logger.warn({ err, lookupRef }, 'Không ghi được payment_notification cho webhook chữ ký sai');
      }

      if (this.auditService) {
        await this.auditService.record(
          {
            actorId: null,
            action: 'PAYMENT_WEBHOOK_INVALID',
            targetType: 'PAYMENT',
            targetId: knownPayment?.id || lookupRef,
            after: { provider: normalizedProvider, eventKey, ref: lookupRef },
            ip,
          },
          { defaultSource: 'BE2', requestId }
        );
      }

      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Chữ ký webhook thanh toán không hợp lệ');
    }

    const txOutcome = await this.runInTx(async (client) => {
      const payment = await this.paymentRepo.findAttemptByRefForUpdate(lookupRef, client);
      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán khớp webhook');
      }

      const insertedNotif = await this.paymentRepo.insertNotification(
        { paymentId: payment.id, eventKey, verified: true },
        client
      );
      if (!insertedNotif) {
        return {
          replayed: true,
          payment,
          transitionedTo: null,
          finalStatus: payment.status,
        };
      }

      if (payload.status === 'SUCCESS') {
        if (payload.amount !== undefined && Number(payload.amount) !== Number(payment.amount)) {
          throw new AppError(422, 'PAYMENT_AMOUNT_MISMATCH', 'Số tiền webhook không khớp số tiền giao dịch', {
            expected: payment.amount,
            received: Number(payload.amount),
          });
        }

        if (payment.status === 'PENDING') {
          const updated = await this.paymentRepo.markSuccessAtomic(payment.id, payload, client);
          if (updated) {
            await this.paymentRepo.insertInflowLedger(
              {
                paymentId: payment.id,
                amount: payment.amount,
                idempotencyKey: `pay-in:${payment.id}`,
              },
              client
            );
            if (this.auditService) {
              await this.auditService.record(
                {
                  actorId: payment.userId,
                  action: 'PAYMENT_SUCCEEDED',
                  targetType: payment.jobId ? 'PRINT_JOB' : payment.fineId ? 'FINE' : 'PAYMENT',
                  targetId: payment.jobId || payment.fineId || payment.id,
                  after: {
                    paymentId: payment.id,
                    be1PaymentRef: payment.be1PaymentRef || payment.id,
                    amount: payment.amount,
                    provider: payment.provider,
                    eventKey,
                  },
                  ip,
                },
                { defaultSource: 'BE2', requestId, client }
              );
            }
            return {
              replayed: false,
              payment: updated,
              transitionedTo: 'SUCCESS',
              finalStatus: 'SUCCESS',
            };
          }
        }

        return {
          replayed: false,
          payment,
          transitionedTo: null,
          finalStatus: payment.status,
        };
      }

      // FAILED hoặc EXPIRED
      if (payment.status === 'PENDING') {
        const nextStatus = payload.status === 'EXPIRED' ? 'EXPIRED' : 'FAILED';
        const updated = await this.paymentRepo.markFailedAtomic(payment.id, nextStatus, payload, client);
        if (updated) {
          if (this.auditService) {
            await this.auditService.record(
              {
                actorId: payment.userId,
                action: nextStatus === 'EXPIRED' ? 'PAYMENT_EXPIRED' : 'PAYMENT_FAILED',
                targetType: payment.jobId ? 'PRINT_JOB' : payment.fineId ? 'FINE' : 'PAYMENT',
                targetId: payment.jobId || payment.fineId || payment.id,
                after: {
                  paymentId: payment.id,
                  be1PaymentRef: payment.be1PaymentRef || payment.id,
                  status: nextStatus,
                  eventKey,
                },
                ip,
              },
              { defaultSource: 'BE2', requestId, client }
            );
          }
          return {
            replayed: false,
            payment: updated,
            transitionedTo: nextStatus,
            finalStatus: nextStatus,
          };
        }
      }

      return {
        replayed: false,
        payment,
        transitionedTo: null,
        finalStatus: payment.status,
      };
    });

    if (txOutcome.replayed) {
      return {
        ok: true,
        replayed: true,
        paymentRef: txOutcome.payment.id,
        status: txOutcome.finalStatus,
      };
    }

    const { payment, transitionedTo } = txOutcome;
    const notifyRef = payment.be1PaymentRef || payment.id;

    if (transitionedTo === 'SUCCESS' && this.be1Client) {
      await this._notifyBe1Success(payment, notifyRef, requestId);
    } else if (transitionedTo === 'FAILED' && payment.jobId && this.be1Client) {
      await this._notifyBe1Failed(payment, notifyRef, requestId);
    }

    return {
      ok: true,
      replayed: false,
      paymentRef: payment.id,
      be1PaymentRef: notifyRef,
      status: txOutcome.finalStatus,
    };
  }

  async _notifyBe1Success(payment, notifyRef, requestId) {
    try {
      if (payment.jobId) {
        await this.be1Client.notifyPrintJobPaymentSucceeded(
          payment.jobId,
          { paymentRef: notifyRef, amount: payment.amount },
          { requestId }
        );
      } else if (payment.fineId) {
        await this.be1Client.notifyFinePaymentSucceeded(
          payment.fineId,
          { paymentRef: notifyRef, amount: payment.amount },
          { requestId }
        );
      }
    } catch (err) {
      logger.warn(
        { err, paymentId: payment.id, notifyRef, jobId: payment.jobId, fineId: payment.fineId },
        'Thông báo kết quả thanh toán SUCCESS sang BE 1 thất bại (không rollback payment)'
      );
      if (this.auditService) {
        await this.auditService
          .record(
            {
              actorId: null,
              action: 'BE1_PAYMENT_NOTIFY_FAILED',
              targetType: 'PAYMENT',
              targetId: payment.id,
              after: { notifyRef, status: 'SUCCESS', error: err.message },
            },
            { defaultSource: 'BE2', requestId }
          )
          .catch(() => {});
      }
    }
  }

  async _notifyBe1Failed(payment, notifyRef, requestId) {
    try {
      await this.be1Client.notifyPrintJobPaymentFailed(
        payment.jobId,
        { paymentRef: notifyRef },
        { requestId }
      );
    } catch (err) {
      logger.warn(
        { err, paymentId: payment.id, notifyRef, jobId: payment.jobId },
        'Thông báo kết quả thanh toán FAILED sang BE 1 thất bại'
      );
      if (this.auditService) {
        await this.auditService
          .record(
            {
              actorId: null,
              action: 'BE1_PAYMENT_NOTIFY_FAILED',
              targetType: 'PAYMENT',
              targetId: payment.id,
              after: { notifyRef, status: 'FAILED', error: err.message },
            },
            { defaultSource: 'BE2', requestId }
          )
          .catch(() => {});
      }
    }
  }

  async sandboxSimulate(paymentRef, { status = 'SUCCESS', eventKey } = {}, { requestId = null, ip = null } = {}) {
    if (this.config.isProduction || process.env.NODE_ENV === 'production') {
      throw new AppError(403, 'SANDBOX_DISABLED', 'Không được phép giả lập thanh toán ở môi trường production');
    }

    const payment = await this.paymentRepo.findAttemptByRef(paymentRef);
    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán');
    }

    const payload = {
      eventKey: eventKey || `sandbox:${payment.id}:${status}`,
      paymentRef: payment.id,
      providerRef: payment.providerRef,
      status,
      amount: payment.amount,
    };
    const signature = this.gateway.signWebhook(payment.provider, payload);
    return this.handleWebhook(payment.provider, payload, signature, { requestId, ip });
  }
}

export function createPaymentService(deps) {
  return new PaymentService(deps);
}
