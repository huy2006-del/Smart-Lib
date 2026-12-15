import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BE2_CLIENT } from '../src/chung/be2/be2.client';
import { Be2FakeClient } from '../src/chung/be2/be2.fake';
import { cauHinhApp } from '../src/tao-app';
import { chayMigration } from '../scripts/migrate';
import { seed } from '../scripts/seed';
import { buocHienTai, maTaiBuoc } from '../01-dinh-danh-phan-quyen/domain/totp';

/** Xóa sạch DB test, chạy migration + seed, dựng app */
export async function dungApp(tuyChinh: (b: TestingModuleBuilder) => TestingModuleBuilder = (b) => b) {
  const url = process.env.DATABASE_URL!;
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await chayMigration(url, () => undefined);
  await seed(url);
  const mod = await tuyChinh(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = cauHinhApp(mod.createNestApplication({ logger: ['error'] }));
  await app.init();
  const be2 = app.get<Be2FakeClient>(BE2_CLIENT);
  const c2 = new Client({ connectionString: url });
  await c2.connect();
  for (const r of (await c2.query('SELECT id, code FROM campus')).rows) be2.campusIds.set(r.code, r.id);
  await c2.end();
  return { app, be2 };
}

/** Bí mật TOTP và bước đã dùng của nhân sự trong test */
const totp = new Map<string, { secret: string; last: number }>();

/** Quên bí mật đã lưu (sau khi quản trị đặt lại 2FA) */
export function quenTotp(email: string) {
  totp.delete(email);
}

/** Nhân sự: đăng nhập, thiết lập 2FA lần đầu, nhập mã TOTP, trả access token có quyền nhân sự */
export async function dangNhapNhanSu(app: INestApplication, email: string) {
  const r = await request(app.getHttpServer()).post('/auth/dev-login').send({ email }).expect(200);
  const t0 = r.body.access_token as string;
  let st = totp.get(email);
  if (!st) {
    const s = await request(app.getHttpServer()).post('/auth/mfa/setup').set('Authorization', `Bearer ${t0}`).expect(201);
    st = { secret: s.body.secret, last: 0 };
    totp.set(email, st);
  }
  const step = Math.max(buocHienTai(), st.last + 1);
  st.last = step;
  const v = await request(app.getHttpServer())
    .post('/auth/mfa/verify')
    .set('Authorization', `Bearer ${t0}`)
    .send({ code: maTaiBuoc(st.secret, step) })
    .expect(200);
  return v.body.access_token as string;
}

export async function dangNhap(app: INestApplication, email: string) {
  const r = await request(app.getHttpServer()).post('/auth/dev-login').send({ email }).expect(200);
  return r.body.access_token as string;
}

export function api(app: INestApplication, token?: string) {
  const s = request(app.getHttpServer());
  const wrap = (req: request.Test) => (token ? req.set('Authorization', `Bearer ${token}`) : req);
  return {
    get: (u: string) => wrap(s.get(u)),
    post: (u: string, idem?: string) => {
      const r = wrap(s.post(u));
      return idem ? r.set('Idempotency-Key', idem) : r;
    },
    put: (u: string) => wrap(s.put(u)),
    patch: (u: string) => wrap(s.patch(u)),
    delete: (u: string) => wrap(s.delete(u)),
  };
}

/** Gọi API nội bộ như BE 2 */
export function noiBo(app: INestApplication) {
  const s = request(app.getHttpServer());
  return {
    get: (u: string) => s.get(u).set('X-Service-Token', 'test-service-token'),
    post: (u: string) => s.post(u).set('X-Service-Token', 'test-service-token'),
  };
}
