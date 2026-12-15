import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BE2_CLIENT, Be2Client } from '../../src/chung/be2/be2.client';
import { AppError } from '../../src/chung/loi';
import { AuthUser, CanVaiTro, ChuaCan2FA, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { Inject } from '@nestjs/common';
import { DuLieuCaNhanService } from '../domain/du-lieu-ca-nhan.service';
import { HoSoService } from '../domain/ho-so.service';
import { XacThucHaiLopService } from '../domain/xac-thuc-hai-lop.service';
import { XacThucService } from '../domain/xac-thuc.service';
import { KhoaTaiKhoanDto, MaXacThucDto, XuLyYeuCauDto, YeuCauDuLieuDto } from './dto';

@ApiTags('01 Định danh – 2FA nhân sự')
@ApiBearerAuth()
@Controller()
export class XacThucHaiLopController {
  constructor(
    private readonly mfa: XacThucHaiLopService,
    private readonly auth: XacThucService,
  ) {}

  @ChuaCan2FA()
  @Post('auth/mfa/setup')
  @ApiOperation({ summary: 'Nhân sự tạo bí mật TOTP (lần đầu). Trả otpauth_url để quét bằng Google/Microsoft Authenticator' })
  thietLap(@NguoiDung() u: AuthUser) {
    return this.mfa.thietLap(u);
  }

  @ChuaCan2FA()
  @Post('auth/mfa/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Nhập mã 6 số. Đúng thì cấp phiên mới có quyền nhân sự (mfa = true)' })
  async xacMinh(@NguoiDung() u: AuthUser, @Body() d: MaXacThucDto) {
    if (!(await this.mfa.xacMinh(u.id, d.code))) throw new AppError(401, 'MFA_INVALID', 'Mã xác thực không đúng hoặc đã dùng');
    return this.auth.phienSau2FA(u.id);
  }

  @CanVaiTro('ADMIN')
  @Delete('admin/staff/:userId/mfa')
  @ApiOperation({ summary: 'Đặt lại 2FA khi nhân sự mất điện thoại (ghi audit)' })
  datLai(@NguoiDung() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string, @Req() req: any) {
    return this.mfa.datLai(u, userId, req.ip);
  }
}

@ApiTags('01 Định danh – dữ liệu cá nhân')
@ApiBearerAuth()
@Controller()
export class DuLieuCaNhanController {
  constructor(
    private readonly svc: DuLieuCaNhanService,
    private readonly hoSo: HoSoService,
    @Inject(BE2_CLIENT) private readonly be2: Be2Client,
  ) {}

  @Get('me/data-export')
  @ApiOperation({ summary: 'UC-22 Xem và tải toàn bộ dữ liệu cá nhân BE 1 đang giữ' })
  xuat(@NguoiDung() u: AuthUser) {
    return this.svc.xuat(u);
  }

  @Post('me/consents/withdraw')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-23 Rút đồng ý xử lý dữ liệu: khóa mượn và in cho tới khi đồng ý lại' })
  rut(@NguoiDung() u: AuthUser) {
    return this.svc.rutDongY(u);
  }

  @Post('me/data-requests')
  @ApiOperation({ summary: 'UC-24 Yêu cầu xóa dữ liệu (ẩn danh hóa tài khoản). Quản trị xử lý' })
  yeuCau(@NguoiDung() u: AuthUser, @Body() d: YeuCauDuLieuDto) {
    return this.svc.taoYeuCau(u, d.kind, d.reason);
  }

  @Get('me/data-requests')
  @ApiOperation({ summary: 'Các yêu cầu dữ liệu của tôi' })
  cuaToi(@NguoiDung() u: AuthUser) {
    return this.svc.cuaToi(u);
  }

  @CanVaiTro('ADMIN')
  @Get('admin/data-requests')
  @ApiOperation({ summary: 'UC-49 Yêu cầu dữ liệu đang chờ xử lý' })
  ds() {
    return this.svc.dsChoXuLy();
  }

  @CanVaiTro('ADMIN')
  @Post('admin/data-requests/:id/process')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-49 Duyệt hoặc từ chối yêu cầu. Duyệt xóa: chỉ khi không còn sách mượn, phạt, lệnh in' })
  xuLy(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: XuLyYeuCauDto, @Req() req: any) {
    return this.svc.xuLy(u, id, d.approve, d.note, req.ip);
  }

  @CanVaiTro('LIBRARIAN')
  @Post('admin/readers/:id/lock')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-38 Khóa bạn đọc thủ công (ghi lý do vào audit)' })
  async khoa(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: KhoaTaiKhoanDto, @Req() req: any) {
    const r = await this.hoSo.khoaThuCong(id, true);
    await this.be2.ghiAudit({ actorId: u.id, action: 'READER_LOCK', targetType: 'USER', targetId: id, after: { reason: d.reason }, ip: req.ip });
    return r;
  }

  @CanVaiTro('LIBRARIAN')
  @Post('admin/readers/:id/unlock')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-38 Mở khóa bạn đọc thủ công' })
  async moKhoa(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: KhoaTaiKhoanDto, @Req() req: any) {
    const r = await this.hoSo.khoaThuCong(id, false);
    await this.be2.ghiAudit({ actorId: u.id, action: 'READER_UNLOCK', targetType: 'USER', targetId: id, after: { reason: d.reason }, ip: req.ip });
    return r;
  }
}
