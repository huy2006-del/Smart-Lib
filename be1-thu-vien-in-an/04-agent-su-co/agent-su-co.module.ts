import { Module } from '@nestjs/common';
import { DinhDanhModule } from '../01-dinh-danh-phan-quyen/dinh-danh.module';
import { InAnModule } from '../03-in-an/in-an.module';
import { AgentController } from './api/agent.controller';
import { QuanTriAgentController } from './api/quan-tri-agent.controller';
import { AgentService } from './domain/agent.service';
import { SuCoService } from './domain/su-co.service';

@Module({
  imports: [DinhDanhModule, InAnModule],
  controllers: [AgentController, QuanTriAgentController],
  providers: [AgentService, SuCoService],
})
export class AgentSuCoModule {}
