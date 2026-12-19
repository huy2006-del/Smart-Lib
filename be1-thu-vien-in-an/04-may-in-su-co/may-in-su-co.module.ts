import { Module } from '@nestjs/common';
import { InAnModule } from '../03-in-an/in-an.module';
import { CongMayInController, QuanTriSuCoController } from './api/quan-tri-su-co.controller';
import { NhaLenhService } from './domain/nha-lenh.service';
import { SuCoService } from './domain/su-co.service';

@Module({
  imports: [InAnModule],
  controllers: [QuanTriSuCoController, CongMayInController],
  providers: [SuCoService, NhaLenhService],
})
export class MayInSuCoModule {}
