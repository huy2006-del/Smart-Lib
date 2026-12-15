import { Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../src/chung/config';
import { DuLieuCaNhanController, XacThucHaiLopController } from './api/du-lieu-ca-nhan.controller';
import { QuanTriNguoiDungController } from './api/quan-tri-nguoi-dung.controller';
import { DuLieuCaNhanService } from './domain/du-lieu-ca-nhan.service';
import { XacThucHaiLopService } from './domain/xac-thuc-hai-lop.service';
import { XacThucController } from './api/xac-thuc.controller';
import { NguoiDungRepo } from './data/nguoi-dung.repo';
import { DANH_BA_GOOGLE, DanhBaGoogleThat, DanhBaRong, XAC_MINH_GOOGLE, XacMinhGoogleThat } from './domain/google';
import { HoSoService } from './domain/ho-so.service';
import { XacThucService } from './domain/xac-thuc.service';

@Module({
  controllers: [XacThucController, QuanTriNguoiDungController, XacThucHaiLopController, DuLieuCaNhanController],
  providers: [
    NguoiDungRepo,
    XacThucService,
    HoSoService,
    XacThucHaiLopService,
    DuLieuCaNhanService,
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
  exports: [NguoiDungRepo, HoSoService, DuLieuCaNhanService],
})
export class DinhDanhModule {}
