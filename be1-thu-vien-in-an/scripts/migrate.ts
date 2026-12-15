/**
 * Chạy migration SQL theo thứ tự tên file trong thư mục migrations/.
 * Mỗi file chạy một lần, ghi vào bảng schema_migrations. Dùng: npm run migrate
 */
import 'dotenv/config';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Client } from 'pg';

export async function chayMigration(databaseUrl: string, log = console.log) {
  const c = new Client({ connectionString: databaseUrl });
  await c.connect();
  try {
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    // Chạy bằng ts-node (scripts/) hoặc bản build (dist/scripts/)
    const dir = [join(__dirname, '..', 'migrations'), join(__dirname, '..', '..', 'migrations')].find(existsSync)!;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      log(`→ ${f}`);
      await c.query('BEGIN');
      try {
        await c.query(readFileSync(join(dir, f), 'utf8'));
        await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`Migration ${f} lỗi: ${(e as Error).message}`);
      }
    }
  } finally {
    await c.end();
  }
}

if (require.main === module) {
  chayMigration(process.env.DATABASE_URL!)
    .then(() => console.log('Migration xong'))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
