import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DinhDanhModule } from '../01-dinh-danh-phan-quyen/dinh-danh.module';
import { ThuVienModule } from '../02-thu-vien/thu-vien.module';
import { InAnModule } from '../03-in-an/in-an.module';
import { MayInSuCoModule } from '../04-may-in-su-co/may-in-su-co.module';
import { ChungModule } from './chung/chung.module';
import { DevStorageController, HealthController } from './he-thong.controller';

@Module({
  imports: [ScheduleModule.forRoot(), ChungModule, DinhDanhModule, ThuVienModule, InAnModule, MayInSuCoModule],
  controllers: [HealthController, ...(process.env.STORAGE_MODE === 's3' ? [] : [DevStorageController])],
})
export class AppModule {}
