import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow, types } from 'pg';
import { APP_CONFIG, AppConfig } from './config';

// numeric (tiền) → number. Tiền VND là số nguyên < 2^53 nên an toàn.
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// int8 (count) → number
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
// date → giữ chuỗi YYYY-MM-DD, tránh lệch múi giờ
types.setTypeParser(1082, (v) => v);

/** Đối tượng chạy truy vấn: Pool hoặc client trong transaction. */
export interface Queryable {
  query<R extends QueryResultRow = any>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

@Injectable()
export class Db implements OnModuleDestroy {
  readonly pool: Pool;

  constructor(@Inject(APP_CONFIG) cfg: AppConfig) {
    this.pool = new Pool({ connectionString: cfg.databaseUrl, max: 20 });
  }

  async many<R extends QueryResultRow = any>(sql: string, params: unknown[] = [], q: Queryable = this.pool): Promise<R[]> {
    return (await q.query<R>(sql, params)).rows;
  }

  async one<R extends QueryResultRow = any>(sql: string, params: unknown[] = [], q: Queryable = this.pool): Promise<R | null> {
    return (await q.query<R>(sql, params)).rows[0] ?? null;
  }

  async exec(sql: string, params: unknown[] = [], q: Queryable = this.pool): Promise<number> {
    return (await q.query(sql, params)).rowCount ?? 0;
  }

  /** Chạy fn trong một transaction; lỗi thì ROLLBACK. */
  async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /**
   * Chạy job định kỳ chỉ trên một máy chủ: dùng pg advisory lock.
   * Máy nào không lấy được khóa thì bỏ qua lượt này.
   */
  async withJobLock(name: string, fn: () => Promise<void>): Promise<boolean> {
    const c = await this.pool.connect();
    try {
      const { rows } = await c.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [name]);
      if (!rows[0].ok) return false;
      try {
        await fn();
      } finally {
        await c.query('SELECT pg_advisory_unlock(hashtext($1))', [name]);
      }
      return true;
    } finally {
      c.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
