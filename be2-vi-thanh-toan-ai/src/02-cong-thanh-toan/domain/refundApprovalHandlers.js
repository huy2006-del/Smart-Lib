import { registerApprovalHandler } from '../../core/approvals/handlerRegistry.js';

/**
 * Đăng ký các actionType hoàn tiền vào `handlerRegistry.js` (`phe_duyet_registry`)
 * khi `createRefundRoutes(deps)` được khởi tạo (không sửa `app.js`).
 */
export function registerRefundApprovalHandlers({ refundService, be1Client }) {
  const forwardDirectSq07ToBe1 = (approval, reviewerId, requestId) =>
    be1Client.recordPrintJobRefund(
      approval.payload.jobId,
      {
        amount: approval.amount,
        reason: approval.reason,
        requestedBy: approval.proposerId,
        approvedBy: reviewerId,
      },
      { idempotencyKey: `approval:${approval.id}`, requestId }
    );

  const handleRefundApproval = async ({ approval, reviewerId, requestId }) => {
    if (approval?.payload?.notifyBe1Refund && !approval?.payload?.refundId && approval?.payload?.jobId) {
      return forwardDirectSq07ToBe1(approval, reviewerId, requestId);
    }
    return refundService.executeApprovedRefund({ approval, reviewerId, requestId });
  };

  registerApprovalHandler('REFUND_OVER_LIMIT', handleRefundApproval);
  registerApprovalHandler('REFUND_NO_ERROR_LOG', handleRefundApproval);
  registerApprovalHandler('REFUND_READER_LIMIT', handleRefundApproval);

  // Chỉ xử lý khi `approval.payload?.refundActionType` có mặt; hoặc chuyển tiếp SQ-07 trực tiếp sang BE 1 khi không có `refundId`.
  registerApprovalHandler('OTHER', async ({ approval, reviewerId, requestId }) => {
    if (approval?.payload?.refundActionType) {
      return refundService.executeApprovedRefund({ approval, reviewerId, requestId });
    }
    if (approval?.payload?.notifyBe1Refund && !approval?.payload?.refundId && approval?.payload?.jobId) {
      return forwardDirectSq07ToBe1(approval, reviewerId, requestId);
    }
    if (
      approval?.payload?.targetService === 'BE1' &&
      typeof approval?.payload?.callbackPath === 'string' &&
      be1Client?.postInternalCallback
    ) {
      return be1Client.postInternalCallback(
        approval.payload.callbackPath,
        {
          approvalId: approval.id,
          actionType: approval.actionType,
          targetRef: approval.targetRef,
          amount: approval.amount,
          proposerId: approval.proposerId,
          reviewerId,
          payload: approval.payload,
        },
        { idempotencyKey: `approval:${approval.id}`, requestId }
      );
    }
    return null;
  });
}
