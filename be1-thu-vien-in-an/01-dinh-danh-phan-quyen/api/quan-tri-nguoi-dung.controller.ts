import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { AuthUser, CanVaiTro, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { HoSoService } from '../domain/ho-so.service';
import { DatNhanSuDto, MangCoSoDto, TaoCoSoDto, ThemTheDto } from './dto';

@ApiTags('01 Định danh – quản trị')
@ApiBearerAuth()
@Controller('admin')
export class QuanTriNguoiDungController {
  constructor(
    private readonly hoSo: HoSoService,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
  ) {}

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2')
  @Get('readers')
  @ApiOperation({ summary: 'UC-32 Tra cứu bạn đọc theo tên, email, mã số SV, mã thẻ' })
  tim(@Query('q') q = '') {
    return this.hoSo.timBanDoc(q.trim());
  }

  @CanVaiTro('LIBRARIAN')
  @Post('readers/:id/cards')
  @ApiOperation({ summary: 'Gắn thẻ từ/NFC/mã vạch cho bạn đọc' })
  async themThe(@Param('id', ParseUUIDPipe) id: string, @Body() d: ThemTheDto, @NguoiDung() u: AuthUser, @Req() req: any) {
    const r = await this.hoSo.themThe(id, d.card_type, d.card_value);
    await this.be2.ghiAudit({ actorId: u.id, action: 'CARD_ADD', targetType: 'USER', targetId: id, after: r, ip: req.ip });
    return r;
  }

  @CanVaiTro('LIBRARIAN')
  @Delete('cards/:cardId')
  @ApiOperation({ summary: 'Khóa thẻ (mất thẻ)' })
  async khoaThe(@Param('cardId', ParseUUIDPipe) cardId: string, @NguoiDung() u: AuthUser, @Req() req: any) {
    const r = await this.hoSo.khoaThe(cardId);
    await this.be2.ghiAudit({ actorId: u.id, action: 'CARD_DISABLE', targetType: 'CARD', targetId: cardId, ip: req.ip });
    return r;
  }

  @CanVaiTro('ADMIN')
  @Get('staff')
  @ApiOperation({ summary: 'UC-47 Danh sách nhân sự' })
  dsNhanSu() {
    return this.hoSo.dsNhanSu();
  }

  @CanVaiTro('ADMIN')
  @Put('staff/:userId')
  @ApiOperation({ summary: 'UC-47 Gán vai trò, cơ sở, mạng được phép cho nhân sự' })
  async datNhanSu(@Param('userId', ParseUUIDPipe) userId: string, @Body() d: DatNhanSuDto, @NguoiDung() u: AuthUser, @Req() req: any) {
    const r = await this.hoSo.datNhanSu(userId, d);
    await this.be2.ghiAudit({ actorId: u.id, action: 'STAFF_SET', targetType: 'USER', targetId: userId, before: r.before, after: r.after, ip: req.ip });
    return r.after;
  }

  @CanVaiTro('ADMIN')
  @Delete('staff/:userId')
  @ApiOperation({ summary: 'UC-47 Thu hồi quyền nhân sự' })
  async xoaNhanSu(@Param('userId', ParseUUIDPipe) userId: string, @NguoiDung() u: AuthUser, @Req() req: any) {
    await this.hoSo.xoaNhanSu(userId);
    await this.be2.ghiAudit({ actorId: u.id, action: 'STAFF_REMOVE', targetType: 'USER', targetId: userId, ip: req.ip });
    return { ok: true };
  }

  @CanVaiTro('ADMIN')
  @Post('campuses')
  @ApiOperation({ summary: 'Thêm cơ sở' })
  taoCoSo(@Body() d: TaoCoSoDto) {
    return this.hoSo.taoCoSo(d.code, d.name, d.is_pilot ?? false);
  }

  @CanVaiTro('ADMIN')
  @Put('campuses/:id/networks')
  @ApiOperation({ summary: 'Đặt dải IP Wi-Fi riêng của cơ sở (app tự nhận cơ sở theo dải này)' })
  async datMang(@Param('id', ParseUUIDPipe) id: string, @Body() d: MangCoSoDto, @NguoiDung() u: AuthUser, @Req() req: any) {
    const r = await this.hoSo.datMangCoSo(id, d.cidrs);
    await this.be2.ghiAudit({ actorId: u.id, action: 'CAMPUS_NETWORK_SET', targetType: 'CAMPUS', targetId: id, after: { cidrs: r.self_service_networks }, ip: req.ip });
    return r;
  }
}
