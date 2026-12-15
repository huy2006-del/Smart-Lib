import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthUser, CanVaiTro, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { AgentService } from '../domain/agent.service';
import { SuCoService } from '../domain/su-co.service';
import { BatSuCoDto, DangKyAgentDto, MaCucBoDto, MayInDto, SuaMayInDto } from './dto';

@ApiTags('04 Agent, máy in, sự cố – quản trị')
@ApiBearerAuth()
@Controller()
export class QuanTriAgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly suCo: SuCoService,
  ) {}

  @Get('incidents/active')
  @ApiOperation({ summary: 'Chế độ sự cố đang bật tại cơ sở (app hiển thị banner)' })
  dangBat(@Query('campus_id', ParseUUIDPipe) campusId: string) {
    return this.suCo.dangBat(campusId);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/incidents')
  @ApiOperation({ summary: 'UC-45 Bật chế độ in miễn phí khi sự cố (toàn hệ thống hoặc theo cơ sở)' })
  bat(@NguoiDung() u: AuthUser, @Body() d: BatSuCoDto, @Req() req: any) {
    return this.suCo.batDau(u, d, req.ip);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/incidents/:id/end')
  @ApiOperation({ summary: 'UC-45 Tắt chế độ sự cố' })
  tat(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.suCo.ketThuc(u, id, req.ip);
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2')
  @Get('admin/incidents')
  @ApiOperation({ summary: 'Lịch sử các đợt sự cố, số tờ và thất thu' })
  @ApiQuery({ name: 'campus_id', required: false })
  ds(@NguoiDung() u: AuthUser, @Query('campus_id') campusId?: string) {
    return this.suCo.ds(u, campusId || undefined);
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2')
  @Get('admin/incidents/:id/report')
  @ApiOperation({ summary: 'Báo cáo thất thu của một đợt sự cố' })
  baoCao(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.suCo.baoCao(u, id);
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2')
  @Get('admin/agents')
  @ApiOperation({ summary: 'Agent và máy in, trạng thái kết nối' })
  @ApiQuery({ name: 'campus_id', required: false })
  dsAgent(@NguoiDung() u: AuthUser, @Query('campus_id') campusId?: string) {
    return this.agent.ds(u, campusId || undefined);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/agents')
  @ApiOperation({ summary: 'Đăng ký agent mới; khóa bí mật chỉ hiện một lần' })
  dangKy(@NguoiDung() u: AuthUser, @Body() d: DangKyAgentDto) {
    return this.agent.dangKy(u, d.campus_id, d.name);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/agents/:id/rotate-secret')
  @ApiOperation({ summary: 'Đổi khóa bí mật agent' })
  doiKhoa(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.agent.doiKhoa(u, id);
  }

  @CanVaiTro('ADMIN')
  @Put('admin/agents/:id/local-code')
  @ApiOperation({ summary: 'UC-50 Đặt mã công tắc sự cố cục bộ (chỉ lưu bản băm)' })
  maCucBo(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: MaCucBoDto) {
    return this.agent.datMaCucBo(u, id, d.code);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/printers')
  @ApiOperation({ summary: 'Thêm máy in (theo kết quả khảo sát hãng, model, năng lực)' })
  themMay(@NguoiDung() u: AuthUser, @Body() d: MayInDto) {
    return this.agent.themMayIn(u, d);
  }

  @CanVaiTro('LIBRARIAN')
  @Patch('admin/printers/:id')
  @ApiOperation({ summary: 'Sửa máy in, tạm ngưng (DISABLED) hoặc mở lại' })
  suaMay(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SuaMayInDto) {
    return this.agent.suaMayIn(u, id, d);
  }
}
