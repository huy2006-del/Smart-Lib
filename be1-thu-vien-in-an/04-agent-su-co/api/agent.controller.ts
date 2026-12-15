import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AgentHienTai, AuthAgent, ChoAgent } from '../../src/chung/xac-thuc/nguoi-dung';
import { LenhInService } from '../../03-in-an/domain/lenh-in.service';
import { AgentService } from '../domain/agent.service';
import { SuCoService } from '../domain/su-co.service';
import { DongBoSuCoDto, GuiSuKienDto, HeartbeatDto, NapTaiMayDto, NhaLenhDto, NhanDienDto } from './dto';

/** API cho agent tại cơ sở. Xác thực: Authorization: Agent <agent_id>:<secret> */
@ApiTags('04 Agent tại cơ sở')
@ApiHeader({ name: 'Authorization', description: 'Agent <agent_id>:<secret>' })
@ChoAgent()
@Controller('agent')
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly lenh: LenhInService,
    private readonly suCo: SuCoService,
  ) {}

  @Post('heartbeat')
  @HttpCode(200)
  @ApiOperation({ summary: 'Báo sống, trạng thái máy in; nhận cấu hình sự cố và mã cục bộ (băm)' })
  heartbeat(@AgentHienTai() a: AuthAgent, @Body() d: HeartbeatDto) {
    return this.agent.heartbeat(a, d);
  }

  @Post('identify')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-14 Xác thực người dùng tại máy bằng thẻ hoặc QR động; trả lệnh chờ in' })
  nhanDien(@AgentHienTai() a: AuthAgent, @Body() d: NhanDienDto) {
    return this.agent.nhanDien(a, d);
  }

  @Post('jobs/:id/release')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-14 Nhả lệnh tới máy in (HELD → RELEASED, chặn nhả hai lần); trả URL PDF ngắn hạn' })
  nha(@AgentHienTai() a: AuthAgent, @Param('id', ParseUUIDPipe) id: string, @Body() d: NhaLenhDto) {
    return this.lenh.nhaLenh(a, id, d.printer_id, d.user_id);
  }

  @Post('events')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sự kiện in (PROGRESS, DONE, JAM...). Chống trùng theo event_id. DONE/JAM thì chốt và trừ tiền' })
  suKien(@AgentHienTai() a: AuthAgent, @Body() d: GuiSuKienDto) {
    return this.lenh.ghiSuKien(a, d.events);
  }

  @Post('jobs/:id/topup-qr')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-15 Tạo QR ngân hàng để nạp tại máy khi thiếu tiền' })
  napTaiMay(@AgentHienTai() a: AuthAgent, @Param('id', ParseUUIDPipe) id: string, @Body() d: NapTaiMayDto) {
    return this.agent.qrNapTaiMay(a, id, d.amount);
  }

  @Post('jobs/:id/retry-hold')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-15 Giữ lại tiền sau khi nạp tại máy' })
  giuLai(@AgentHienTai() a: AuthAgent, @Param('id', ParseUUIDPipe) id: string) {
    return this.agent.thuGiuLai(a, id);
  }

  @Get('offline-cache')
  @ApiOperation({ summary: 'Bộ đệm lệnh HELD tại cơ sở để vẫn in được khi server sập (băm mã thẻ, không gửi mã gốc)' })
  boDem(@AgentHienTai() a: AuthAgent) {
    return this.agent.boDemOffline(a);
  }

  @Post('incidents/sync')
  @HttpCode(200)
  @ApiOperation({ summary: 'SQ-08 Đồng bộ các đợt sự cố bật bằng mã cục bộ và các lần in miễn phí' })
  dongBo(@AgentHienTai() a: AuthAgent, @Body() d: DongBoSuCoDto) {
    return this.suCo.dongBoTuAgent(a, d.incidents);
  }
}
