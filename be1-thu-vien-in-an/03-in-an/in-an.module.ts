import { Module } from '@nestjs/common';
import { SuCoRepo } from '../04-agent-su-co/data/su-co.repo';
import { InAnController, NoiBoController } from './api/in-an.controller';
import { InAnJob } from './domain/in-an.job';
import { LenhInService } from './domain/lenh-in.service';
import { MienPhiService } from './domain/mien-phi.service';
import { TepInService } from './domain/tep-in.service';

@Module({
  controllers: [InAnController, NoiBoController],
  providers: [TepInService, LenhInService, MienPhiService, SuCoRepo, InAnJob],
  exports: [LenhInService, TepInService, MienPhiService, SuCoRepo],
})
export class InAnModule {}
