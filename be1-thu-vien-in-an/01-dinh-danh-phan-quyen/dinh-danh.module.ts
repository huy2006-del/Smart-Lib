import { Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../src/chung/config';
import { QuanTriNguoiDungController } from './api/quan-tri-nguoi-dung.controller';
import { XacThucController } from './api/xac-thuc.controller';
import { NguoiDungRepo } from './data/nguoi-dung.repo';
import { DANH_BA_GOOGLE, DanhBaGoogleThat, DanhBaRong, XAC_MINH_GOOGLE, XacMinhGoogleThat } from './domain/google';
import { HoSoService } from './domain/ho-so.service';
import { XacThucService } from './domain/xac-thuc.service';

@Module({
  controllers: [XacThucController, QuanTriNguoiDungController],
  providers: [
    NguoiDungRepo,
    XacThucService,
    HoSoService,
    {
      provide: XAC_MINH_GOOGLE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => new XacMinhGoogleThat(c.auth.googleClientIds, c.auth.googleAllowedDomain),
    },
    {
      provide: DANH_BA_GOOGLE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) =>
        c.auth.directorySaJson && c.auth.directoryAdminEmail
          ? new DanhBaGoogleThat(c.auth.directorySaJson, c.auth.directoryAdminEmail)
          : new DanhBaRong(),
    },
  ],
  exports: [NguoiDungRepo, HoSoService],
})
export class DinhDanhModule {}
