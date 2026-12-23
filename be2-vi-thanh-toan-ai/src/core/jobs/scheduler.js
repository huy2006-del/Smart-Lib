import cron from 'node-cron';
import { getDb } from '../db.js';
import { logger } from '../logger.js';
import { runJob06Retention } from './job06Anonymize.js';

const JOB06_LOCK_ID = 702006;

async function runWithAdvisoryLock(lockId, taskName, fn) {
  const client = await getDb().connect();
  let acquired = false;
  try {
    const res = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [lockId]);
    acquired = Boolean(res.rows[0]?.locked);
    if (!acquired) {
      logger.info({ taskName }, 'Replica khác đang giữ khóa, bỏ qua lượt chạy này');
      return;
    }
    await fn();
  } catch (err) {
    logger.error({ err, taskName }, 'Tác vụ scheduler gặp lỗi');
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [lockId]).catch(() => {});
    }
    client.release();
  }
}

export function startScheduler(config) {
  if (!config.SCHEDULER_ENABLED) {
    logger.info('Scheduler BE 2 đang tắt (SCHEDULER_ENABLED=false)');
    return [];
  }

  const tasks = [];
  if (!cron.validate(config.JOB06_CRON)) {
    throw new Error(`JOB06_CRON không hợp lệ: ${config.JOB06_CRON}`);
  }

  const job06Task = cron.schedule(
    config.JOB06_CRON,
    () => {
      void runWithAdvisoryLock(JOB06_LOCK_ID, 'JOB-06', () => runJob06Retention({ config }));
    },
    { timezone: config.TZ }
  );

  tasks.push(job06Task);
  logger.info({ cron: config.JOB06_CRON, tz: config.TZ }, 'Đã đăng ký scheduler JOB-06');
  return tasks;
}

export function stopScheduler(tasks = []) {
  for (const task of tasks) {
    task.stop();
  }
}
