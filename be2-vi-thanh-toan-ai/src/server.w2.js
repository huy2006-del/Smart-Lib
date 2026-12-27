import { getConfig } from './core/config.js';
import { initDb, closeDb } from './core/db.js';
import { logger } from './core/logger.js';
import { startScheduler, stopScheduler } from './core/jobs/scheduler.js';
import { createAppW2 } from './app.w2.js';

async function bootstrap() {
  const config = getConfig();
  initDb(config.DATABASE_URL);

  const app = createAppW2(config);
  const scheduledTasks = startScheduler(config);

  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info(
      { port: config.PORT, env: config.NODE_ENV, paymentMode: config.PAYMENT_MODE },
      `Smart-Lib BE 2 (W2) đang chạy tại http://0.0.0.0:${config.PORT} (Swagger: /docs, W2 spec: /openapi.w2.json)`
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Đang tắt BE 2 (W2) an toàn (graceful shutdown)...');
    stopScheduler(scheduledTasks);
    server.close(async () => {
      await closeDb();
      logger.info('Đã đóng kết nối HTTP và PostgreSQL.');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Khởi động BE 2 (W2) thất bại');
  process.exit(1);
});
