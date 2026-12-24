import pg from 'pg';
import { logger } from './logger.js';

const { Pool } = pg;

let pool = null;

export function initDb(databaseUrl) {
  if (pool) return pool;
  pool = new Pool({
    connectionString: databaseUrl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', (err) => {
    logger.error({ err }, 'Lỗi bất ngờ trên PostgreSQL pool idle client');
  });

  return pool;
}

export function getDb() {
  if (!pool) {
    throw new Error('PostgreSQL pool chưa được khởi tạo. Hãy gọi initDb(config.DATABASE_URL) trước.');
  }
  return pool;
}

export function query(text, params = []) {
  return getDb().query(text, params);
}

export async function withTransaction(fn) {
  const client = await getDb().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  const start = Date.now();
  await getDb().query('SELECT 1');
  return { ok: true, latencyMs: Date.now() - start };
}

export async function closeDb() {
  if (pool) {
    const closing = pool;
    pool = null;
    await closing.end();
  }
}
