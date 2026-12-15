import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, AppConfig, loadConfig } from './config';
import { Db } from './db';
import { AppErrorFilter } from './loi';
import { AuthGuard } from './xac-thuc/auth.guard';
import { ChongTrungInterceptor } from './chong-trung';
import { BE2_CLIENT } from './be2/be2.client';
import { Be2FakeClient } from './be2/be2.fake';
import { Be2HttpClient } from './be2/be2.http';
import { KHO_FILE } from './luu-tru/kho-file';
import { KhoFileBoNho } from './luu-tru/kho-file.memory';
import { KhoFileS3 } from './luu-tru/kho-file.s3';
import { DichVuThongBao } from './thong-bao';

const cfg = loadConfig();

@Global()
@Module({
  imports: [JwtModule.register({ global: true, secret: cfg.auth.jwtSecret })],
  providers: [
    { provide: APP_CONFIG, useValue: cfg },
    Db,
    ChongTrungInterceptor,
    DichVuThongBao,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AppErrorFilter },
    {
      provide: BE2_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => (c.be2.mode === 'http' ? new Be2HttpClient(c.be2.baseUrl, c.serviceToken) : new Be2FakeClient()),
    },
    {
      provide: KHO_FILE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) =>
        c.storage.mode === 's3'
          ? new KhoFileS3(c.storage.bucket, {
              endpoint: c.storage.endpoint,
              region: c.storage.region,
              accessKey: c.storage.accessKey,
              secretKey: c.storage.secretKey,
            })
          : new KhoFileBoNho(`http://localhost:${c.port}`),
    },
  ],
  exports: [APP_CONFIG, Db, ChongTrungInterceptor, DichVuThongBao, BE2_CLIENT, KHO_FILE],
})
export class ChungModule {}
