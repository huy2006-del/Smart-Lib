import crypto from 'node:crypto';
import { AppError, isUuid } from '../../core/errors.js';
import { checkIdempotency, hashPayload, saveIdempotency } from '../../core/idempotency.js';

function parseJobIdFromTargetRef(targetRef) {
  if (typeof targetRef !== 'string') return null;
  const trimmed = targetRef.trim();
  if (trimmed.startsWith('print_job:')) {
    const candidate = trimmed.slice('print_job:'.length).trim();
    return isUuid(candidate) ? candidate : null;
  }
  return isUuid(trimmed) ? trimmed : null;
}

export class RefundService {
  constructor({
    config,
    be1Client,
    auditService,
    approvalRepo,
    refundRepo,
    refundLimitRepo,
    ledgerRepo,
    refundGatewayAdapter,
    runInTx,
    idempotency = { checkIdempotency, saveIdempotency },
  }) {
    this.config = config;
    this.be1Client = be1Client;
    this.auditService = auditService;
    this.approvalRepo = approvalRepo;
    this.refundRepo = refundRepo;
    this.refundLimitRepo = refundLimitRepo;
    this.ledgerRepo = ledgerRepo;
    this.refundGatewayAdapter = refundGatewayAdapter;
    this.runInTx = runInTx;
    this.idempotency = idempotency;
  }

  /**
   * UC-33: Hoàn tiền lệnh in lỗi / miễn phí tờ in.
   */
  async createRefund(input, { user, idempotencyKey = null, requestId = null, ip = null }) {
    const scope = 'POST:/refunds';
    const idemPayload = {
      staffId: user.id,
      jobId: input.jobId,
      amount: input.amount ?? null,
      reason: input.reason,
      paymentRef: input.paymentRef ?? null,
    };

    // 1. Kiểm tra idempotency & đồng bộ trạng thái approval bị từ chối/hủy trước khi gọi BE 1
    const preCheck = await this.runInTx(async (client) => {
      if (idempotencyKey) {
        if (typeof client?.query === 'function') {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${scope}:${idempotencyKey}`]);
        }
        const idem = await this.idempotency.checkIdempotency(client, {
          scope,
          key: idempotencyKey,
          payload: idemPayload,
        });
        if (idem.hit) {
          return { replayed: true, statusCode: idem.statusCode, body: idem.body };
        }
      }

      await this.refundRepo.syncRejectedOrCancelledForJob(input.jobId, client);
      const activeExisting = await this.refundRepo.findActiveByJobId(input.jobId, client);
      if (activeExisting) {
        if (['PENDING', 'APPROVED'].includes(activeExisting.status)) {
          throw new AppError(
            409,
            'REFUND_PENDING_EXISTS',
            'Lệnh in này đang có yêu cầu hoàn tiền chờ duyệt',
            { refundId: activeExisting.id, approvalId: activeExisting.approvalId }
          );
        }
        throw new AppError(409, 'REFUND_ALREADY_DONE', 'Lệnh in này đã được hoàn tiền trước đó', {
          refundId: activeExisting.id,
        });
      }

      return { replayed: false };
    });

    if (preCheck.replayed) {
      return preCheck;
    }

    // 2. Hỏi BE 1 điều kiện hoàn tiền (log lỗi, hạn mức bạn đọc 30d, tự hoàn tiền, trạng thái lệnh)
    let be1Check;
    try {
      be1Check = await this.be1Client.checkPrintJobRefund(
        input.jobId,
        {
          requestedBy: user.id,
          amount: input.amount !== undefined && input.amount !== null ? input.amount : undefined,
        },
        { requestId }
      );
    } catch (err) {
      if (err instanceof AppError && err.status === 403 && err.code === 'SELF_REFUND') {
        await this.auditService.record(
          {
            staffId: user.id,
            action: 'SELF_REFUND_ATTEMPT',
            targetRef: `print_job:${input.jobId}`,
            targetType: 'PRINT_JOB',
            targetId: input.jobId,
            after: { amount: input.amount ?? null, reason: input.reason },
            ip,
            sourceService: 'BE2',
          },
          { requestId }
        );
      }
      throw err;
    }

    const reasons = Array.isArray(be1Check?.reasons) ? be1Check.reasons : [];
    if (reasons.includes('REFUND_ALREADY_DONE')) {
      throw new AppError(409, 'REFUND_ALREADY_DONE', 'Lệnh này đã được hoàn tiền, mỗi lệnh chỉ hoàn một lần', {
        reasons,
      });
    }
    if (reasons.includes('SELF_REFUND')) {
      await this.auditService.record(
        {
          staffId: user.id,
          action: 'SELF_REFUND_ATTEMPT',
          targetRef: `print_job:${input.jobId}`,
          targetType: 'PRINT_JOB',
          targetId: input.jobId,
          after: { amount: input.amount ?? null, reason: input.reason },
          ip,
          sourceService: 'BE2',
        },
        { requestId }
      );
      throw new AppError(403, 'SELF_REFUND', 'Không được tự hoàn tiền cho chính mình', { reasons });
    }
    if (reasons.includes('JOB_NOT_FINISHED')) {
      throw new AppError(422, 'JOB_NOT_FINISHED', 'Lệnh chưa in xong, chưa hoàn được', { reasons });
    }
    if (reasons.includes('REFUND_EXCEEDS_JOB')) {
      throw new AppError(422, 'REFUND_EXCEEDS_JOB', 'Số tiền hoàn vượt số tiền đã trừ của lệnh', { reasons });
    }

    const refundAmount =
      input.amount !== undefined && input.amount !== null
        ? Number(input.amount)
        : Number(be1Check?.amount ?? be1Check?.max_amount ?? 0);

    if (!Number.isFinite(refundAmount) || refundAmount < 0) {
      throw new AppError(400, 'INVALID_REFUND_AMOUNT', 'Số tiền hoàn không hợp lệ');
    }
    if (
      be1Check?.max_amount !== undefined &&
      be1Check?.max_amount !== null &&
      refundAmount > Number(be1Check.max_amount)
    ) {
      throw new AppError(422, 'REFUND_EXCEEDS_JOB', 'Số tiền hoàn vượt số tiền đã trừ của lệnh');
    }

    const freeSheets = Number(be1Check?.free_sheets ?? 0);
    const requestHash = idempotencyKey ? hashPayload(idemPayload) : null;

    // 3. Giao dịch kiểm tra payment, refund_limit & tạo PENDING approval hoặc hoàn tiền tự động
    return this.runInTx(async (client) => {
      if (idempotencyKey) {
        if (typeof client?.query === 'function') {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${scope}:${idempotencyKey}`]);
        }
        const idem = await this.idempotency.checkIdempotency(client, {
          scope,
          key: idempotencyKey,
          payload: idemPayload,
        });
        if (idem.hit) {
          return { replayed: true, statusCode: idem.statusCode, body: idem.body };
        }
      }

      await this.refundRepo.syncRejectedOrCancelledForJob(input.jobId, client);
      const concurrentExisting = await this.refundRepo.findActiveByJobId(input.jobId, client);
      if (concurrentExisting) {
        if (['PENDING', 'APPROVED'].includes(concurrentExisting.status)) {
          throw new AppError(409, 'REFUND_PENDING_EXISTS', 'Lệnh in này đang có yêu cầu hoàn tiền chờ duyệt', {
            refundId: concurrentExisting.id,
            approvalId: concurrentExisting.approvalId,
          });
        }
        throw new AppError(409, 'REFUND_ALREADY_DONE', 'Lệnh in này đã được hoàn tiền trước đó', {
          refundId: concurrentExisting.id,
        });
      }

      let payment = null;
      if (refundAmount > 0) {
        if (input.paymentRef) {
          payment = await this.refundRepo.findPaymentByRef(input.paymentRef, client);
          if (!payment) {
            throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán tương ứng');
          }
          if (payment.jobId && payment.jobId !== input.jobId) {
            throw new AppError(422, 'PAYMENT_JOB_MISMATCH', 'Giao dịch thanh toán không khớp với lệnh in');
          }
        } else {
          payment = await this.refundRepo.findPaymentByJobId(input.jobId, client);
          if (!payment) {
            throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán cho lệnh in này');
          }
        }

        if (payment.status !== 'SUCCESS') {
          throw new AppError(409, 'PAYMENT_NOT_SUCCEEDED', 'Giao dịch thanh toán chưa ở trạng thái SUCCESS', {
            paymentId: payment.id,
            status: payment.status,
          });
        }

        const alreadyRefunded = await this.refundRepo.sumActiveOrCompletedByPaymentId(payment.id, client);
        if (alreadyRefunded + refundAmount > Number(payment.amount)) {
          throw new AppError(422, 'REFUND_EXCEEDS_PAYMENT', 'Tổng tiền hoàn vượt quá số tiền đã thanh toán');
        }
      }

      // Kiểm tra hạn mức refund_limit của nhân sự
      const activeLimit = await this.refundLimitRepo.findActiveForStaff(user.id, new Date(), client);
      const todayTotal = await this.refundRepo.sumDailyStaffRefunds(
        user.id,
        this.config?.TZ || 'Asia/Ho_Chi_Minh',
        client
      );
      const isAdmin = String(user.role || '').toUpperCase() === 'ADMIN';

      let exceedsStaffLimit = false;
      if (refundAmount > 0) {
        if (activeLimit) {
          exceedsStaffLimit =
            refundAmount > Number(activeLimit.perAction) ||
            todayTotal + refundAmount > Number(activeLimit.perDay);
        } else if (!isAdmin) {
          exceedsStaffLimit = true;
        }
      }

      const needsBe1Admin =
        be1Check?.allowed_for_librarian === false ||
        Boolean(be1Check?.requires_admin) ||
        reasons.includes('NEEDS_ADMIN_NO_ERROR_LOG') ||
        reasons.includes('NEEDS_ADMIN_READER_LIMIT');

      const requiresApproval = needsBe1Admin || exceedsStaffLimit;
      const refundId = crypto.randomUUID();

      if (requiresApproval) {
        const refundActionType = needsBe1Admin
          ? reasons.includes('NEEDS_ADMIN_NO_ERROR_LOG')
            ? 'REFUND_NO_ERROR_LOG'
            : 'REFUND_READER_LIMIT'
          : 'REFUND_OVER_LIMIT';

        // Khi BE 1 yêu cầu ADMIN (NEEDS_ADMIN_*), dùng actionType='OTHER' (chỉ ADMIN duyệt được theo ApprovalRequest.js)
        // kèm payload.refundActionType để chặn ACCOUNTANT ngay trước khi commit.
        const approvalActionType = needsBe1Admin ? 'OTHER' : 'REFUND_OVER_LIMIT';

        const approval = await this.approvalRepo.insert(
          {
            proposerId: user.id,
            actionType: approvalActionType,
            targetRef: `print_job:${input.jobId}`,
            reason: input.reason,
            amount: refundAmount,
            campusId: user.campusIds?.[0] ?? null,
            payload: {
              jobId: input.jobId,
              refundId,
              paymentId: payment?.id ?? null,
              amount: refundAmount,
              freeSheets,
              requestedBy: user.id,
              refundActionType,
              be1Reasons: reasons,
              exceedsStaffLimit,
            },
            requestId,
          },
          client
        );

        await this.auditService.record(
          {
            staffId: user.id,
            approvalId: approval.id,
            action: 'APPROVAL_CREATED',
            targetRef: approval.targetRef,
            targetType: 'approval_request',
            targetId: approval.id,
            after: {
              actionType: approval.actionType,
              refundActionType,
              amount: approval.amount,
              status: approval.status,
              reason: approval.reason,
            },
            ip,
            sourceService: 'BE2',
          },
          { requestId, client }
        );

        const refund = await this.refundRepo.insert(
          {
            id: refundId,
            approvalId: approval.id,
            paymentId: payment?.id ?? null,
            jobId: input.jobId,
            requestedBy: user.id,
            amount: refundAmount,
            freeSheets,
            status: 'PENDING',
            reason: input.reason,
            idempotencyKey,
          },
          client
        );

        await this.auditService.record(
          {
            staffId: user.id,
            approvalId: approval.id,
            action: 'REFUND_PENDING_APPROVAL',
            targetRef: `refund:${refund.id}`,
            targetType: 'refund',
            targetId: refund.id,
            after: {
              jobId: input.jobId,
              amount: refundAmount,
              freeSheets,
              approvalActionType,
              refundActionType,
            },
            ip,
            sourceService: 'BE2',
          },
          { requestId, client }
        );

        const body = {
          status: 'PENDING_APPROVAL',
          approval: typeof approval.toJSON === 'function' ? approval.toJSON() : approval,
          refund,
        };

        if (idempotencyKey) {
          await this.idempotency.saveIdempotency(client, {
            scope,
            key: idempotencyKey,
            requestHash,
            statusCode: 202,
            body,
          });
        }

        return { replayed: false, statusCode: 202, body };
      }

      // Tự động duyệt & hoàn tất (AUTO_APPROVED -> COMPLETED)
      await this.refundRepo.insert(
        {
          id: refundId,
          approvalId: null,
          paymentId: payment?.id ?? null,
          jobId: input.jobId,
          requestedBy: user.id,
          amount: refundAmount,
          freeSheets,
          status: 'AUTO_APPROVED',
          reason: input.reason,
          idempotencyKey,
        },
        client
      );

      const be1Refund = await this.be1Client.recordPrintJobRefund(
        input.jobId,
        {
          amount: refundAmount,
          reason: input.reason,
          requestedBy: user.id,
          approvedBy: null,
        },
        { idempotencyKey: `refund:${refundId}`, requestId }
      );

      const gwResult =
        refundAmount > 0
          ? await this.refundGatewayAdapter.executeRefund({
              refundId,
              payment,
              amount: refundAmount,
              reason: input.reason,
              idempotencyKey: `refund:${refundId}`,
            })
          : { skipped: true, providerRefundRef: null };

      const completedRefund = await this.refundRepo.updateCompleted(
        refundId,
        {
          providerRefundRef: gwResult?.providerRefundRef ?? null,
          be1RefundId: be1Refund?.refund_id ?? null,
          freeSheets: Number(be1Refund?.free_sheets ?? freeSheets),
        },
        client
      );

      let ledgerResult = null;
      if (refundAmount > 0) {
        ledgerResult = await this.ledgerRepo.recordRefundOutflow(
          {
            refundId,
            paymentId: payment?.id ?? null,
            amount: refundAmount,
            idempotencyKey: `refund-out:${refundId}`,
          },
          client
        );
      }

      await this.auditService.record(
        {
          staffId: user.id,
          action: 'REFUND_CREATED',
          targetRef: `refund:${refundId}`,
          targetType: 'refund',
          targetId: refundId,
          after: {
            jobId: input.jobId,
            amount: refundAmount,
            freeSheets: completedRefund.freeSheets,
            status: completedRefund.status,
            providerRefundRef: completedRefund.providerRefundRef,
            be1RefundId: completedRefund.be1RefundId,
          },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      const body = {
        status: 'COMPLETED',
        refund: completedRefund,
        ledgerEntry: ledgerResult?.entry ?? null,
        be1Refund: be1Refund ?? null,
      };

      if (idempotencyKey) {
        await this.idempotency.saveIdempotency(client, {
          scope,
          key: idempotencyKey,
          requestHash,
          statusCode: 201,
          body,
        });
      }

      return { replayed: false, statusCode: 201, body };
    });
  }

  /**
   * Thực thi hoàn tiền sau khi `approval_request` được APPROVED (handlerRegistry / SQ-07).
   */
  async executeApprovedRefund({ approval, reviewerId, requestId = null, ip = null }) {
    let existingRefund = await this.refundRepo.findByApprovalId(approval.id);
    if (!existingRefund && approval.payload?.refundId) {
      existingRefund = await this.refundRepo.findById(approval.payload.refundId);
    }

    if (existingRefund && existingRefund.status === 'COMPLETED') {
      return existingRefund;
    }

    const jobId =
      existingRefund?.jobId || approval.payload?.jobId || parseJobIdFromTargetRef(approval.targetRef);
    if (!jobId) {
      throw new AppError(400, 'MISSING_JOB_ID', 'Thiếu jobId trong yêu cầu phê duyệt hoàn tiền');
    }

    const amount = existingRefund ? Number(existingRefund.amount) : Number(approval.amount ?? 0);
    const reason = existingRefund?.reason || approval.reason;
    const requestedBy = existingRefund?.requestedBy || approval.proposerId;

    const be1Refund = await this.be1Client.recordPrintJobRefund(
      jobId,
      {
        amount,
        reason,
        requestedBy,
        approvedBy: reviewerId,
      },
      { idempotencyKey: `approval:${approval.id}`, requestId }
    );

    let payment = null;
    if (amount > 0) {
      const paymentRef = existingRefund?.paymentId || approval.payload?.paymentId || null;
      if (paymentRef) {
        payment = await this.refundRepo.findPaymentByRef(paymentRef);
      }
      if (!payment) {
        payment = await this.refundRepo.findPaymentByJobId(jobId);
      }
    }

    const gwResult =
      amount > 0
        ? await this.refundGatewayAdapter.executeRefund({
            refundId: existingRefund?.id || approval.id,
            payment,
            amount,
            reason,
            idempotencyKey: `approval:${approval.id}`,
          })
        : { skipped: true, providerRefundRef: null };

    return this.runInTx(async (client) => {
      let savedRefund;
      if (existingRefund) {
        savedRefund = await this.refundRepo.updateCompleted(
          existingRefund.id,
          {
            approvedBy: reviewerId,
            providerRefundRef: gwResult?.providerRefundRef ?? null,
            be1RefundId: be1Refund?.refund_id ?? null,
            freeSheets: Number(be1Refund?.free_sheets ?? existingRefund.freeSheets ?? 0),
          },
          client
        );
      } else {
        savedRefund = await this.refundRepo.insert(
          {
            id: approval.payload?.refundId || undefined,
            approvalId: approval.id,
            paymentId: payment?.id ?? approval.payload?.paymentId ?? null,
            jobId,
            requestedBy,
            approvedBy: reviewerId,
            amount,
            freeSheets: Number(be1Refund?.free_sheets ?? approval.payload?.freeSheets ?? 0),
            status: 'COMPLETED',
            reason,
            providerRefundRef: gwResult?.providerRefundRef ?? null,
            be1RefundId: be1Refund?.refund_id ?? null,
          },
          client
        );
      }

      if (amount > 0) {
        await this.ledgerRepo.recordRefundOutflow(
          {
            refundId: savedRefund.id,
            paymentId: savedRefund.paymentId ?? payment?.id ?? null,
            amount,
            idempotencyKey: `refund-out:${savedRefund.id}`,
          },
          client
        );
      }

      await this.auditService.record(
        {
          staffId: reviewerId,
          approvalId: approval.id,
          action: 'REFUND_APPROVED',
          targetRef: `refund:${savedRefund.id}`,
          targetType: 'refund',
          targetId: savedRefund.id,
          after: {
            jobId,
            amount,
            freeSheets: savedRefund.freeSheets,
            status: savedRefund.status,
            providerRefundRef: savedRefund.providerRefundRef,
            be1RefundId: savedRefund.be1RefundId,
          },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      return savedRefund;
    });
  }

  /**
   * Hợp đồng nội bộ BE 1 -> BE 2 (`http.py`): POST /payments/:paymentRef/refunds
   */
  async refundByPaymentRef(paymentRef, input, { idempotencyKey, requestId = null, ip = null }) {
    const scope = `POST:/payments/${paymentRef}/refunds`;
    const idemPayload = { paymentRef, amount: input.amount, reason: input.reason };
    const requestHash = hashPayload(idemPayload);

    return this.runInTx(async (client) => {
      if (idempotencyKey && typeof client?.query === 'function') {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${scope}:${idempotencyKey}`]);
      }
      const idem = await this.idempotency.checkIdempotency(client, {
        scope,
        key: idempotencyKey,
        payload: idemPayload,
      });
      if (idem.hit) {
        return { replayed: true, statusCode: idem.statusCode, body: idem.body };
      }

      const payment = await this.refundRepo.findPaymentByRef(paymentRef, client);
      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán để hoàn tiền');
      }
      if (payment.status !== 'SUCCESS') {
        throw new AppError(409, 'PAYMENT_NOT_SUCCEEDED', 'Chỉ hoàn tiền được cho giao dịch đã SUCCESS', {
          paymentId: payment.id,
          status: payment.status,
        });
      }

      const alreadyRefunded = await this.refundRepo.sumActiveOrCompletedByPaymentId(payment.id, client);
      if (alreadyRefunded + input.amount > Number(payment.amount)) {
        throw new AppError(422, 'REFUND_EXCEEDS_PAYMENT', 'Tổng số tiền hoàn vượt quá số tiền giao dịch gốc');
      }

      const refundId = crypto.randomUUID();
      const gwResult = await this.refundGatewayAdapter.executeRefund({
        refundId,
        payment,
        amount: input.amount,
        reason: input.reason,
        idempotencyKey,
      });

      const refund = await this.refundRepo.insert(
        {
          id: refundId,
          paymentId: payment.id,
          jobId: null,
          fineId: payment.fineId ?? null,
          amount: input.amount,
          freeSheets: 0,
          status: 'COMPLETED',
          reason: input.reason,
          idempotencyKey,
          providerRefundRef: gwResult?.providerRefundRef ?? null,
        },
        client
      );

      await this.ledgerRepo.recordRefundOutflow(
        {
          refundId: refund.id,
          paymentId: payment.id,
          amount: input.amount,
          idempotencyKey: `refund-out:${refund.id}`,
        },
        client
      );

      await this.auditService.record(
        {
          action: 'PRINT_REFUND',
          targetRef: `payment:${payment.id}`,
          targetType: 'payment',
          targetId: payment.id,
          after: {
            refundId: refund.id,
            amount: input.amount,
            reason: input.reason,
            providerRefundRef: refund.providerRefundRef,
          },
          ip,
          sourceService: 'BE1',
        },
        { requestId, client }
      );

      const body = {
        refundRef: refund.id,
        refundId: refund.id,
        paymentId: payment.id,
        amount: refund.amount,
        status: refund.status,
        providerRefundRef: refund.providerRefundRef,
      };

      await this.idempotency.saveIdempotency(client, {
        scope,
        key: idempotencyKey,
        requestHash,
        statusCode: 201,
        body,
      });

      return { replayed: false, statusCode: 201, body };
    });
  }

  async listRefunds(filters) {
    await this.refundRepo.syncAllPendingRejectedOrCancelled();
    return this.refundRepo.list(filters);
  }

  async getRefundById(id) {
    await this.refundRepo.syncByRefundId(id);
    const refund = await this.refundRepo.findById(id);
    if (!refund) {
      throw new AppError(404, 'REFUND_NOT_FOUND', 'Không tìm thấy yêu cầu hoàn tiền');
    }
    return refund;
  }

  async listRefundLimits(filters) {
    return this.refundLimitRepo.list(filters);
  }

  async getMyRefundLimit(staffId) {
    const [limit, todayTotal] = await Promise.all([
      this.refundLimitRepo.findActiveForStaff(staffId, new Date()),
      this.refundRepo.sumDailyStaffRefunds(staffId, this.config?.TZ || 'Asia/Ho_Chi_Minh'),
    ]);

    return {
      staffId,
      configured: Boolean(limit),
      limit,
      todayTotal,
      remainingToday: limit ? Math.max(0, Number(limit.perDay) - todayTotal) : null,
    };
  }

  async setRefundLimit({ staffId, perAction, perDay, validFrom, validTo = null }, { user, requestId = null, ip = null }) {
    return this.runInTx(async (client) => {
      const saved = await this.refundLimitRepo.upsertForStaff(
        {
          staffId,
          perAction,
          perDay,
          validFrom: validFrom ? new Date(validFrom) : new Date(),
          validTo: validTo ? new Date(validTo) : null,
          updatedBy: user.id,
        },
        client
      );

      await this.auditService.record(
        {
          staffId: user.id,
          action: 'REFUND_LIMIT_SET',
          targetRef: `staff:${staffId}`,
          targetType: 'refund_limit',
          targetId: saved.id,
          after: {
            staffId,
            perAction: saved.perAction,
            perDay: saved.perDay,
            validFrom: saved.validFrom,
            validTo: saved.validTo,
          },
          ip,
          sourceService: 'BE2',
        },
        { requestId, client }
      );

      return saved;
    });
  }
}

export function createRefundService(deps) {
  return new RefundService(deps);
}
