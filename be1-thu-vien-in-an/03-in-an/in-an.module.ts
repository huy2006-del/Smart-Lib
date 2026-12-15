import { Module } from '@nestjs/common';
import { SuCoRepo } from '../04-may-in-su-co/data/su-co.repo';
import { HoanTienService } from './domain/hoan-tien.service';
import { InAnController, NoiBoController } from './api/in-an.controller';
import { InAnJob } from './domain/in-an.job';
import { LenhInService } from './domain/lenh-in.service';
import { MienPhiService } from './domain/mien-phi.service';
import { TepInService } from './domain/tep-in.service';

@Module({
  controllers: [InAnController, NoiBoController],
  providers: [TepInService, LenhInService, MienPhiService, HoanTienService, SuCoRepo, InAnJob],
  exports: [LenhInService, TepInService, MienPhiService, SuCoRepo],
})
export class InAnModule {}
