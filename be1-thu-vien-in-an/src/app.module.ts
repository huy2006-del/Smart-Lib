import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { DinhDanhModule } from '../01-dinh-danh-phan-quyen/dinh-danh.module';
import { ThuVienModule } from '../02-thu-vien/thu-vien.module';
import { InAnModule } from '../03-in-an/in-an.module';
import { AgentSuCoModule } from '../04-agent-su-co/agent-su-co.module';
import { ChungModule } from './chung/chung.module';
import { DevStorageController, HealthController } from './he-thong.controller';

@Module({
  imports: [ScheduleModule.forRoot(), ChungModule, DinhDanhModule, ThuVienModule, InAnModule, AgentSuCoModule],
  controllers: [HealthController, ...(process.env.STORAGE_MODE === 's3' ? [] : [DevStorageController])],
})
export class AppModule {}
