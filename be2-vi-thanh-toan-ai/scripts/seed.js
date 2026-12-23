import 'dotenv/config';
import pg from 'pg';

const SEED_ENABLED = String(process.env.SEED_DEMO ?? 'false').toLowerCase() === 'true';
const NODE_ENV = process.env.NODE_ENV ?? 'development';

// UUID cố định để seed chạy lặp lại (idempotent) không sinh dữ liệu trùng
const SEED_IDS = {
  CAMPUS_CS1: '11111111-1111-4111-8111-111111111101',
  PRICE_TABLE_V1: '22222222-2222-4222-8222-222222222201',
  AGENT_CS1: '33333333-3333-4333-8333-333333333301',
  PRINTER_1: '44444444-4444-4444-8444-444444444401',
  PRINTER_2: '44444444-4444-4444-8444-444444444402',
};

async function runSeed() {
  if (!SEED_ENABLED || NODE_ENV === 'production') {
    console.log('[seed] Bỏ qua seed (SEED_DEMO != true hoặc đang ở production).');
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Thiếu biến môi trường DATABASE_URL');
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query('BEGIN');

    // 1. Bảng giá mặc định khớp fake.py của BE 1 (A4 ĐT 500đ, màu 2.000đ, A3 x2, 2 mặt x1.5, ngoài SV x1.2)
    await client.query(
      `INSERT INTO price_table (id, version, valid_from, valid_to)
       VALUES ($1, 'v1.0-default', '2026-01-01T00:00:00+07:00', NULL)
       ON CONFLICT (version) DO NOTHING`,
      [SEED_IDS.PRICE_TABLE_V1]
    );

    const groups = ['STUDENT', 'LECTURER', 'STAFF'];
    const sizes = ['A4', 'A3'];
    const colors = [false, true];
    const sidesList = [1, 2];

    for (const group of groups) {
      for (const size of sizes) {
        for (const color of colors) {
          for (const sides of sidesList) {
            let unit = color ? 2000 : 500;
            if (size === 'A3') unit *= 2;
            if (sides === 2) unit = Math.round(unit * 1.5);
            if (group !== 'STUDENT') unit = Math.round(unit * 1.2);
            await client.query(
              `INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (table_id, reader_group, paper_size, color, sides) DO NOTHING`,
              [SEED_IDS.PRICE_TABLE_V1, group, size, color, sides, unit]
            );
          }
        }
      }
    }

    // 2. Agent & máy in mẫu khớp MAY_IN_MAU trong BE 1 (fake.py)
    await client.query(
      `INSERT INTO site_agent (id, campus_id, version, last_seen, online)
       VALUES ($1, $2, '1.0.0-mock', now(), true)
       ON CONFLICT (id) DO NOTHING`,
      [SEED_IDS.AGENT_CS1, SEED_IDS.CAMPUS_CS1]
    );

    await client.query(
      `INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
       VALUES
         ($1, $3, 'SLP1.CS1-T1-01', 'Tầng 1 · Máy 01', 'READY', true, true),
         ($2, $3, 'SLP1.CS1-T2-02', 'Tầng 2 · Máy 02 (đen trắng)', 'READY', false, false)
       ON CONFLICT (qr_code) DO NOTHING`,
      [SEED_IDS.PRINTER_1, SEED_IDS.PRINTER_2, SEED_IDS.AGENT_CS1]
    );

    await client.query('COMMIT');
    console.log('[seed] Đã nạp dữ liệu mẫu BE 2 (bảng giá v1.0-default + 2 máy in SLP1.CS1-*).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

runSeed().catch((err) => {
  console.error('[seed] LỖI:', err);
  process.exit(1);
});
