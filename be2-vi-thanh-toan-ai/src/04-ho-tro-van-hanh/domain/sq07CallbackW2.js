/**
 * [TV1 Tuần 2] Tinh chỉnh callback SQ-07:
 *  - Quét các `approval_request` có `status = 'APPROVED' AND execution_status = 'FAILED'`
 *    và gọi lại `approvalService.retryExecution(id)` idempotent bằng khóa `approval:${id}`.
 *  - Xử lý nhất quán cả đề xuất xuất phát từ BE 2 (`handlerRegistry`) lẫn từ BE 1 (`notifyBe1Refund`).
 */
export function createSq07CallbackW2({ alertW2Repo, approvalService }) {
  return {
    async retryFailedApprovals({ limit = 50, actionType } = {}, { user = null, requestId = null, ip = null } = {}) {
      const candidates = await alertW2Repo.findFailedApprovedApprovals({ limit, actionType });

      let succeeded = 0;
      let failed = 0;
      const items = [];

      for (const row of candidates) {
        try {
          const updated = await approvalService.retryExecution(row.id, { user, requestId, ip });
          const ok = updated.executionStatus === 'SUCCEEDED' || updated.executionStatus === 'SKIPPED';
          if (ok) {
            succeeded += 1;
          } else {
            failed += 1;
          }
          items.push({
            id: row.id,
            actionType: row.action_type || updated.actionType,
            targetRef: row.target_ref || updated.targetRef,
            executionStatus: updated.executionStatus,
            executionError: updated.executionError ?? null,
          });
        } catch (err) {
          failed += 1;
          items.push({
            id: row.id,
            actionType: row.action_type,
            targetRef: row.target_ref,
            executionStatus: 'FAILED',
            executionError: err?.message || 'Lỗi khi chạy lại callback SQ-07',
          });
        }
      }

      return {
        scanned: candidates.length,
        retried: items.length,
        succeeded,
        failed,
        items,
      };
    },
  };
}
