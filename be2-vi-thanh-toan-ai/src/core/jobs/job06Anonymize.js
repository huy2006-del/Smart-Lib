import { withTransaction } from '../db.js';
import { isUuid } from '../errors.js';
import { logger } from '../logger.js';

/**
 * JOB-06 (SRS §5.3): Ẩn danh và dọn dữ liệu quá thời hạn lưu trữ ở BE 2.
 * - audit_log: quá 24 tháng -> XÓA (khớp trigger append-only).
 * - chat_session, answer, support_ticket, price_snapshot, payment.user_id: quá 12 tháng -> ẨN DANH.
 * - idempotency_record: quá 7 ngày -> XÓA (khớp BE 1 du_lieu_ca_nhan.py).
 * - ledger_entry: KHÔNG xóa/ẩn danh (giữ tối thiểu 10 năm theo Luật Kế toán).
 */
export async function runJob06Retention({ config, requestId = null }) {
  const auditMonths = Math.max(24, Number(config.RETENTION_AUDIT_MONTHS || 24));
  const aiMonths = Math.max(1, Number(config.RETENTION_AI_CHAT_MONTHS || 12));
  const ticketMonths = Math.max(1, Number(config.RETENTION_TICKET_MONTHS || 12));
  const paymentUserMonths = Math.max(1, Number(config.RETENTION_PAYMENT_USER_MONTHS || 12));
  const anonId = config.ANONYMIZED_USER_ID;

  return withTransaction(async (client) => {
    const auditDel = await client.query(
      `DELETE FROM audit_log
       WHERE created_at < now() - make_interval(months => $1)`,
      [auditMonths]
    );

    const answerAnon = await client.query(
      `UPDATE answer
       SET question = '[ANONYMIZED]', response = '[ANONYMIZED]'
       WHERE created_at < now() - make_interval(months => $1)
         AND (question <> '[ANONYMIZED]' OR response <> '[ANONYMIZED]')`,
      [aiMonths]
    );

    const sessionAnon = await client.query(
      `UPDATE chat_session
       SET user_id = $2
       WHERE started_at < now() - make_interval(months => $1)
         AND user_id <> $2`,
      [aiMonths, anonId]
    );

    const ticketAnon = await client.query(
      `UPDATE support_ticket
       SET user_id = $2
       WHERE created_at < now() - make_interval(months => $1)
         AND status IN ('RESOLVED', 'CLOSED')
         AND user_id <> $2`,
      [ticketMonths, anonId]
    );

    const snapshotAnon = await client.query(
      `UPDATE price_snapshot
       SET user_id = $2
       WHERE expires_at < now() - make_interval(months => $1)
         AND user_id <> $2`,
      [paymentUserMonths, anonId]
    );

    const paymentUnlink = await client.query(
      `UPDATE payment
       SET user_id = NULL
       WHERE created_at < now() - make_interval(months => $1)
         AND user_id IS NOT NULL`,
      [paymentUserMonths]
    );

    const idemDel = await client.query(
      `DELETE FROM idempotency_record WHERE created_at < now() - interval '7 days'`
    );

    const summary = {
      deletedAuditLogs: auditDel.rowCount,
      deletedIdempotencyRecords: idemDel.rowCount,
      anonymizedAnswers: answerAnon.rowCount,
      anonymizedChatSessions: sessionAnon.rowCount,
      anonymizedTickets: ticketAnon.rowCount,
      anonymizedPriceSnapshots: snapshotAnon.rowCount,
      unlinkedPayments: paymentUnlink.rowCount,
    };

    await client.query(
      `INSERT INTO audit_log (staff_id, action, target_ref, target_type, target_id, after_data, request_id, source_service)
       VALUES (NULL, 'RETENTION_JOB_COMPLETED', 'job:JOB-06', 'job', 'JOB-06', $1::jsonb, $2, 'SCHEDULER')`,
      [JSON.stringify(summary), requestId]
    );

    logger.info({ requestId, summary }, 'JOB-06 retention hoàn tất');
    return summary;
  });
}

/**
 * Ẩn danh dữ liệu cá nhân của MỘT bạn đọc tại BE 2 (phục vụ UC-49).
 */
export async function anonymizeReaderData(userId, { config, actorId = null, reason = 'UC-49 approved deletion', requestId = null }) {
  const anonId = config.ANONYMIZED_USER_ID;

  return withTransaction(async (client) => {
    const answerAnon = await client.query(
      `UPDATE answer a
       SET question = '[ANONYMIZED]', response = '[ANONYMIZED]'
       FROM chat_session s
       WHERE a.session_id = s.id AND s.user_id = $1
         AND (a.question <> '[ANONYMIZED]' OR a.response <> '[ANONYMIZED]')`,
      [userId]
    );

    const sessionAnon = await client.query(
      `UPDATE chat_session SET user_id = $2 WHERE user_id = $1`,
      [userId, anonId]
    );

    const ticketAnon = await client.query(
      `UPDATE support_ticket SET user_id = $2 WHERE user_id = $1`,
      [userId, anonId]
    );

    const snapshotAnon = await client.query(
      `UPDATE price_snapshot SET user_id = $2 WHERE user_id = $1`,
      [userId, anonId]
    );

    const paymentUnlink = await client.query(
      `UPDATE payment SET user_id = NULL WHERE user_id = $1`,
      [userId]
    );

    const summary = {
      userId,
      anonymizedAnswers: answerAnon.rowCount,
      anonymizedChatSessions: sessionAnon.rowCount,
      anonymizedTickets: ticketAnon.rowCount,
      anonymizedPriceSnapshots: snapshotAnon.rowCount,
      unlinkedPayments: paymentUnlink.rowCount,
      ledgerPreserved: true,
    };

    const staffId = isUuid(actorId) ? actorId : null;

    await client.query(
      `INSERT INTO audit_log (staff_id, actor_ref, action, target_ref, target_type, target_id, after_data, request_id, source_service)
       VALUES ($1, $2, 'USER_DATA_ANONYMIZED', $3, 'app_user', $4, $5::jsonb, $6, 'BE1')`,
      [
        staffId,
        staffId ? null : actorId ? String(actorId) : null,
        `app_user:${userId}`,
        userId,
        JSON.stringify({ reason, ...summary }),
        requestId,
      ]
    );

    return summary;
  });
}

/**
 * Xuất dữ liệu cá nhân của một bạn đọc lưu tại BE 2 (phục vụ UC-22).
 */
export async function exportReaderPrivacyData(userId, client) {
  const [paymentsRes, refundsRes, snapshotsRes, sessionsRes, ticketsRes] = await Promise.all([
    client.query(
      `SELECT id, job_id, fine_id, provider, amount::text AS amount, status, provider_ref, created_at
       FROM payment WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    ),
    client.query(
      `SELECT r.id, r.payment_id, r.amount::text AS amount, r.status, r.reason, r.created_at
       FROM refund r
       JOIN payment p ON p.id = r.payment_id
       WHERE p.user_id = $1
       ORDER BY r.created_at DESC`,
      [userId]
    ),
    client.query(
      `SELECT id, rule_id, amount::text AS amount, billable_sheets, expires_at, used_at
       FROM price_snapshot WHERE user_id = $1 ORDER BY expires_at DESC`,
      [userId]
    ),
    client.query(
      `SELECT s.id, s.started_at, s.ended_at,
              COALESCE(
                json_agg(
                  json_build_object(
                    'id', a.id,
                    'question', a.question,
                    'response', a.response,
                    'createdAt', a.created_at,
                    'helpful', f.helpful
                  ) ORDER BY a.created_at ASC
                ) FILTER (WHERE a.id IS NOT NULL),
                '[]'::json
              ) AS answers
       FROM chat_session s
       LEFT JOIN answer a ON a.session_id = s.id
       LEFT JOIN feedback f ON f.answer_id = a.id
       WHERE s.user_id = $1
       GROUP BY s.id
       ORDER BY s.started_at DESC`,
      [userId]
    ),
    client.query(
      `SELECT id, job_id, payment_id, level, status, created_at
       FROM support_ticket WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    ),
  ]);

  return {
    userId,
    payments: paymentsRes.rows,
    refunds: refundsRes.rows,
    priceSnapshots: snapshotsRes.rows,
    chatSessions: sessionsRes.rows,
    supportTickets: ticketsRes.rows,
  };
}
