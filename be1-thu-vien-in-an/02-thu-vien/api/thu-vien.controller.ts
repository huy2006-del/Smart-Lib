import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ChongTrung } from '../../src/chung/chong-trung';
import { AuthUser, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { DanhMucService } from '../domain/danh-muc.service';
import { DatTruocService } from '../domain/dat-truoc.service';
import { MuonTraService } from '../domain/muon-tra.service';
import { PhatService } from '../domain/phat.service';
import { KhongTichHopGuard } from './khong-tich-hop.guard';
import { DatTruocDto, MuonDto } from './dto';

@ApiTags('02 Thư viện – bạn đọc')
@ApiBearerAuth()
@Controller()
export class ThuVienController {
  constructor(
    private readonly danhMuc: DanhMucService,
    private readonly muonTra: MuonTraService,
    private readonly datTruoc: DatTruocService,
    private readonly phat: PhatService,
  ) {}

  @Get('titles')
  @ApiOperation({ summary: 'UC-04 Tra cứu sách và tồn kho theo cơ sở' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'campus_id', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'size', required: false })
  tim(@Query('q') q = '', @Query('campus_id') campusId?: string, @Query('page') page = '1', @Query('size') size = '20') {
    return this.danhMuc.tim(q.trim(), campusId || undefined, Math.max(1, +page || 1), Math.min(100, Math.max(1, +size || 20)));
  }

  @Get('titles/:id')
  @ApiOperation({ summary: 'Chi tiết đầu sách, tồn kho từng cơ sở, vị trí kệ' })
  chiTiet(@Param('id', ParseUUIDPipe) id: string) {
    return this.danhMuc.chiTiet(id);
  }

  @Post('loans')
  @ChongTrung()
  @ApiOperation({ summary: 'UC-05 Tự mượn bằng quét mã vạch (SQ-02)' })
  muon(@NguoiDung() u: AuthUser, @Body() d: MuonDto, @Req() req: any) {
    return this.muonTra.tuMuon(u, d.barcode, d.campus_id, req.ip);
  }

  @Post('returns')
  @ChongTrung()
  @ApiOperation({ summary: 'UC-06 Tự trả sách bằng quét mã vạch' })
  tra(@NguoiDung() u: AuthUser, @Body() d: MuonDto, @Req() req: any) {
    return this.muonTra.tuTra(u, d.barcode, d.campus_id, req.ip);
  }

  @Post('loans/:id/renew')
  @ApiOperation({ summary: 'UC-07 Gia hạn' })
  giaHan(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.muonTra.giaHan(u, id);
  }

  @Get('me/loans')
  @ApiOperation({ summary: 'Sách đang mượn và lịch sử. due_within=7: sắp đến hạn trong 7 ngày (dùng cho trợ lý AI)' })
  @ApiQuery({ name: 'status', required: false, enum: ['open', 'all'] })
  @ApiQuery({ name: 'due_within', required: false })
  cuaToi(@NguoiDung() u: AuthUser, @Query('status') status = 'open', @Query('due_within') dueWithin?: string) {
    return this.muonTra.cuaToi(u, status !== 'all', dueWithin ? +dueWithin : undefined);
  }

  @Post('reservations')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-08 Đặt trước sách đang có người mượn (tắt khi tích hợp phần mềm thư viện: đặt tại quầy)' })
  dat(@NguoiDung() u: AuthUser, @Body() d: DatTruocDto) {
    return this.datTruoc.dat(u, d.title_id, d.pickup_campus_id);
  }

  @Get('me/reservations')
  @ApiOperation({ summary: 'Lượt đặt trước của tôi, kèm vị trí hàng đợi' })
  datCuaToi(@NguoiDung() u: AuthUser) {
    return this.datTruoc.cuaToi(u);
  }

  @Delete('reservations/:id')
  @ApiOperation({ summary: 'Hủy đặt trước' })
  huy(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.datTruoc.huy(u, id);
  }

  @Get('me/fines')
  @ApiOperation({ summary: 'UC-10 Xem tiền phạt' })
  @ApiQuery({ name: 'status', required: false, enum: ['UNPAID', 'PAID', 'WAIVED'] })
  phatCuaToi(@NguoiDung() u: AuthUser, @Query('status') status?: string) {
    return this.phat.cuaToi(u, status);
  }

  @Post('fines/:id/pay')
  @ChongTrung()
  @ApiOperation({ summary: 'UC-10 Trả phạt (SQ-11). PER_JOB: trả về link MoMo/VietQR; WALLET: trừ ví' })
  traPhat(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.phat.tra(u, id);
  }
}
