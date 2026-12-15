/**
 * Dữ liệu mẫu cho dev: 5 cơ sở, chính sách mượn theo BRD 4.3, vài bạn đọc, thủ thư, quản trị,
 * sách và bản sách, một agent + máy in. Chạy lại được (bỏ qua bản ghi đã có). Dùng: npm run seed
 */
import 'dotenv/config';
import { createHash } from 'crypto';
import { Client } from 'pg';

export const DEV_AGENT_ID = '44e7dc39-f01c-5809-86f0-6e2e7541221a';
export const DEV_AGENT_SECRET = 'dev-agent-secret-cs1';

export async function seed(databaseUrl: string) {
  const c = new Client({ connectionString: databaseUrl });
  await c.connect();
  const q = (sql: string, p: unknown[] = []) => c.query(sql, p);
  try {
    const campuses = [
      ['CS1', 'Cơ sở 1 · Trung tâm', true],
      ['CS2', 'Cơ sở 2', false],
      ['CS3', 'Cơ sở 3', false],
      ['CS4', 'Cơ sở 4', false],
      ['CS5', 'Cơ sở 5', false],
    ];
    for (const [code, name, pilot] of campuses) {
      await q('INSERT INTO campus (code, name, is_pilot) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING', [code, name, pilot]);
    }
    const cs1 = (await q(`SELECT id FROM campus WHERE code = 'CS1'`)).rows[0].id;

    // Chính sách mặc định BRD 4.3 (nhà trường chốt lại)
    const pol = [
      ['STUDENT', 'BOOK', 6, 30, 1, 15, 1000],
      ['LECTURER', 'BOOK', 15, 90, 2, 30, 1000],
      ['STAFF', 'BOOK', 15, 90, 2, 30, 1000],
      ['STUDENT', 'THESIS', 0, 0, 0, 0, 0],
      ['LECTURER', 'THESIS', 0, 0, 0, 0, 0],
      ['STAFF', 'THESIS', 0, 0, 0, 0, 0],
      ['STUDENT', 'RARE', 0, 0, 0, 0, 0],
      ['LECTURER', 'RARE', 0, 0, 0, 0, 0],
      ['STAFF', 'RARE', 0, 0, 0, 0, 0],
    ];
    for (const p of pol) {
      const exists = await q('SELECT 1 FROM loan_policy WHERE user_group = $1 AND material_type = $2', [p[0], p[1]]);
      if (!exists.rowCount) {
        await q(
          `INSERT INTO loan_policy (user_group, material_type, max_items, loan_days, max_renewals, renew_days, fine_per_day, effective_from)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-01-01')`,
          p,
        );
      }
    }

    const users = [
      ['anh.nm22@truong.edu.vn', 'Nguyễn Minh Anh', '22510423', 'STUDENT'],
      ['binh.tv23@truong.edu.vn', 'Trần Văn Bình', '23510001', 'STUDENT'],
      ['lan.gv@truong.edu.vn', 'Phạm Thị Lan', 'GV0012', 'LECTURER'],
      ['thuthu.cs1@truong.edu.vn', 'Lê Thu Thủy', 'CB0101', 'STAFF'],
      ['quantri@truong.edu.vn', 'Hoàng Quản Trị', 'CB0001', 'STAFF'],
    ];
    for (const [email, name, code, grp] of users) {
      await q(
        `INSERT INTO app_user (email, full_name, student_code, user_group, home_campus_id, last_synced_at) VALUES ($1,$2,$3,$4,$5, now())
         ON CONFLICT (email) DO NOTHING`,
        [email, name, code, grp, cs1],
      );
    }
    const uid = async (email: string) => (await q('SELECT id FROM app_user WHERE email = $1', [email])).rows[0].id;
    const thuThu = await uid('thuthu.cs1@truong.edu.vn');
    const quanTri = await uid('quantri@truong.edu.vn');
    await q(`INSERT INTO staff_account (user_id, role) VALUES ($1,'LIBRARIAN') ON CONFLICT DO NOTHING`, [thuThu]);
    await q(`INSERT INTO staff_campus_scope (user_id, campus_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [thuThu, cs1]);
    await q(`INSERT INTO staff_account (user_id, role, mfa_required) VALUES ($1,'ADMIN', true) ON CONFLICT DO NOTHING`, [quanTri]);
    await q(`INSERT INTO card_mapping (user_id, card_type, card_value) VALUES ($1,'MAGNETIC','MG-0093381') ON CONFLICT DO NOTHING`, [await uid('anh.nm22@truong.edu.vn')]);

    const titles = [
      ['978-604-0-12345-6', 'Học máy cơ bản', 'Vũ Hữu Tiệp', 'NXB Khoa học và Kỹ thuật', 2025, 'Tin học', 'BOOK', ['0100500000', '0100500001']],
      ['978-604-1-11111-1', 'Cấu trúc dữ liệu và giải thuật', 'Lê Minh Hoàng', 'NXB ĐHQG', 2023, 'Tin học', 'BOOK', ['0100500100']],
      ['978-604-2-22222-2', 'Kinh tế vĩ mô', 'N. Gregory Mankiw', 'NXB Thống kê', 2022, 'Kinh tế', 'BOOK', ['0100500200', '0100500201', '0100500202']],
      [null, 'Luận văn: Hệ thống thư viện thông minh', 'Nguyễn Văn A', 'Trường', 2024, 'Luận văn', 'THESIS', ['0100500300']],
    ] as const;
    for (const [isbn, name, authors, pub, year, subject, type, barcodes] of titles) {
      let t = (await q('SELECT id FROM title WHERE name = $1', [name])).rows[0];
      if (!t) {
        t = (await q(
          `INSERT INTO title (isbn, name, authors, publisher, pub_year, subject, material_type) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [isbn, name, authors, pub, year, subject, type],
        )).rows[0];
      }
      for (const [i, b] of barcodes.entries()) {
        await q(`INSERT INTO copy (title_id, barcode, campus_id, shelf_code) VALUES ($1,$2,$3,$4) ON CONFLICT (barcode) DO NOTHING`, [t.id, b, cs1, `B3-${10 + i}`]);
      }
    }

    const hash = createHash('sha256').update(DEV_AGENT_SECRET).digest('hex');
    await q(
      `INSERT INTO site_agent (id, campus_id, name, version, secret_hash) VALUES ($1,$2,'Agent CS1 (dev)','0.1.0',$3) ON CONFLICT (id) DO NOTHING`,
      [DEV_AGENT_ID, cs1, hash],
    );
    const pr = await q('SELECT 1 FROM printer WHERE agent_id = $1', [DEV_AGENT_ID]);
    if (!pr.rowCount) {
      await q(
        `INSERT INTO printer (campus_id, agent_id, name, vendor, model, firmware, supports_user_auth, supports_copy_count, supports_color, supports_a3)
         VALUES ($1,$2,'Tầng 1 · Máy 01','Ricoh','IM C3000','1.08',true,true,true,true)`,
        [cs1, DEV_AGENT_ID],
      );
    }
  } finally {
    await c.end();
  }
}

if (require.main === module) {
  seed(process.env.DATABASE_URL!)
    .then(() => console.log(`Seed xong. Agent dev: Authorization: Agent ${DEV_AGENT_ID}:${DEV_AGENT_SECRET}`))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
