import { Module } from '@nestjs/common';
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
  controllers: [ThuVienController, QuanTriThuVienController],
  providers: [ThuVienRepo, MuonTraService, DatTruocService, PhatService, DanhMucService, ChinhSachService, DongBoOfflineService, BaoCaoService, NhacHanJob],
  exports: [MuonTraService, NhacHanJob, DatTruocService],
})
export class ThuVienModule {}
