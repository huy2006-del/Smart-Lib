import { Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../src/chung/config';
import { NoiBoThuVienController } from './api/noi-bo-thu-vien.controller';
import { PhanMemRiengAdapter } from './data/tich-hop/phan-mem-rieng.adapter';
import { RestAdapter } from './data/tich-hop/rest.adapter';
import { Sip2Adapter } from './data/tich-hop/sip2.adapter';
import { KhongTichHop, THU_VIEN_NGOAI } from './data/tich-hop/thu-vien-ngoai';
import { DinhDanhModule } from '../01-dinh-danh-phan-quyen/dinh-danh.module';
import { QuanTriThuVienController } from './api/quan-tri-thu-vien.controller';
import { ThuVienController } from './api/thu-vien.controller';
import { ThuVienRepo } from './data/thu-vien.repo';
import { BaoCaoService } from './domain/bao-cao.service';
import { ChinhSachService } from './domain/chinh-sach.service';
import { DanhMucService } from './domain/danh-muc.service';
import { DatTruocService } from './domain/dat-truoc.service';
import { DongBoOfflineService } from './domain/dong-bo-offline.service';
import { MuonTraService } from './domain/muon-tra.service';
import { NhacHanJob } from './domain/nhac-han.job';
import { PhatService } from './domain/phat.service';

@Module({
  imports: [DinhDanhModule],
  controllers: [ThuVienController, QuanTriThuVienController, NoiBoThuVienController],
  providers: [
    {
      provide: THU_VIEN_NGOAI,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) =>
        c.ils.mode === 'SIP2'
          ? new Sip2Adapter(c.ils.sip2)
          : c.ils.mode === 'REST'
            ? new RestAdapter(c.ils.rest.baseUrl, c.ils.rest.token)
            : c.ils.mode === 'CUSTOM'
              ? new PhanMemRiengAdapter(c.ils.custom.baseUrl, c.ils.custom.token)
              : new KhongTichHop(),
    },
    ThuVienRepo, MuonTraService, DatTruocService, PhatService, DanhMucService, ChinhSachService, DongBoOfflineService, BaoCaoService, NhacHanJob],
  exports: [MuonTraService, NhacHanJob, DatTruocService, PhatService, THU_VIEN_NGOAI],
})
export class ThuVienModule {}
