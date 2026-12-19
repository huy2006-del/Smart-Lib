import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ChongTrung } from '../../src/chung/chong-trung';
import { AuthUser, CanVaiTro, ChoDichVu, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { LenhInService } from '../../03-in-an/domain/lenh-in.service';
import { NhaLenhService } from '../domain/nha-lenh.service';
import { SuCoService } from '../domain/su-co.service';
import { BatSuCoDto, GuiSuKienDto, NhaTaiMayDto } from './dto';

@ApiTags('04 Máy in, sự cố')
@ApiBearerAuth()
@Controller()
export class QuanTriSuCoController {
  constructor(
    private readonly suCo: SuCoService,
    private readonly nha: NhaLenhService,
  ) {}

  @Post('print-jobs/release')
  @ChongTrung()
  @HttpCode(200)
  @ApiOperation({
    summary: 'UC-14 Nhả lệnh bằng cách quét QR cố định dán trên máy in (SQ-04). Chỉ nhận từ mạng thư viện',
  })
  nhaTaiMay(@NguoiDung() u: AuthUser, @Body() d: NhaTaiMayDto, @Req() req: any) {
    return this.nha.nhaTaiMay(u, d.printer_qr, d.job_ids, req.ip);
  }

  @Get('incidents/active')
  @ApiOperation({ summary: 'Chế độ sự cố đang bật tại cơ sở (app hiển thị banner)' })
  dangBat(@Query('campus_id', ParseUUIDPipe) campusId: string) {
    return this.suCo.dangBat(campusId);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/incidents')
  @ApiOperation({ summary: 'UC-45 Bật chế độ in miễn phí khi sự cố (rút gọn: server trung tâm vẫn chạy)' })
  bat(@NguoiDung() u: AuthUser, @Body() d: BatSuCoDto, @Req() req: any) {
    return this.suCo.batDau(u, d, req.ip);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/incidents/:id/end')
  @ApiOperation({ summary: 'UC-45 Tắt chế độ sự cố' })
  tat(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.suCo.ketThuc(u, id, req.ip);
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT')
  @Get('admin/incidents')
  @ApiOperation({ summary: 'Lịch sử các đợt sự cố, số tờ và thất thu' })
  @ApiQuery({ name: 'campus_id', required: false })
  ds(@NguoiDung() u: AuthUser, @Query('campus_id') campusId?: string) {
    return this.suCo.ds(u, campusId || undefined);
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT')
  @Get('admin/incidents/:id/report')
  @ApiOperation({ summary: 'Báo cáo thất thu của một đợt sự cố' })
  baoCao(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.suCo.baoCao(u, id);
  }
}

/**
 * Giao diện với agent máy in (thuộc BE 2). Agent báo sự kiện cho BE 2, BE 2 chuyển về đây.
 * Xác thực bằng X-Service-Token. BE 1 không nói chuyện trực tiếp với agent.
 */
@ApiTags('Nội bộ – BE 2 gọi')
@ChoDichVu()
@Controller('internal')
export class CongMayInController {
  constructor(private readonly lenh: LenhInService) {}

  @Post('print-jobs/events')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sự kiện in từ agent (qua BE 2). Chống trùng theo event_id; DONE/JAM thì chốt lệnh và quyết toán' })
  suKien(@Body() d: GuiSuKienDto) {
    return this.lenh.ghiSuKien(d.events);
  }
}
