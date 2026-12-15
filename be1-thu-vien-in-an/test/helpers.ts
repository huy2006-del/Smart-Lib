import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BE2_CLIENT } from '../src/chung/be2/be2.client';
import { Be2FakeClient } from '../src/chung/be2/be2.fake';
import { cauHinhApp } from '../src/tao-app';
import { chayMigration } from '../scripts/migrate';
import { DEV_AGENT_ID, DEV_AGENT_SECRET, seed } from '../scripts/seed';

export const AGENT_AUTH = `Agent ${DEV_AGENT_ID}:${DEV_AGENT_SECRET}`;

/** Xóa sạch DB test, chạy migration + seed, dựng app */
export async function dungApp() {
  const url = process.env.DATABASE_URL!;
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await chayMigration(url, () => undefined);
  await seed(url);
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = cauHinhApp(mod.createNestApplication({ logger: ['error'] }));
  await app.init();
  return { app, be2: app.get<Be2FakeClient>(BE2_CLIENT) };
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

export function agent(app: INestApplication) {
  const s = request(app.getHttpServer());
  return {
    get: (u: string) => s.get(u).set('Authorization', AGENT_AUTH),
    post: (u: string) => s.post(u).set('Authorization', AGENT_AUTH),
  };
}
