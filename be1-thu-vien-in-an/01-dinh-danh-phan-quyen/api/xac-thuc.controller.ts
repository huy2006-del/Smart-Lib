import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CongKhai, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { HoSoService } from '../domain/ho-so.service';
import { XacThucService } from '../domain/xac-thuc.service';
import { DangNhapDevDto, DangNhapGoogleDto, DongYDto, LamMoiDto } from './dto';

@ApiTags('01 Định danh')
@Controller()
export class XacThucController {
  constructor(
    private readonly auth: XacThucService,
    private readonly hoSo: HoSoService,
  ) {}

  @CongKhai()
  @Post('auth/google')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-01 Đăng nhập bằng Google (SQ-01)' })
  dangNhap(@Body() d: DangNhapGoogleDto) {
    return this.auth.dangNhapGoogle(d.id_token);
  }

  @CongKhai()
  @Post('auth/dev-login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Đăng nhập thử cho dev/test (chỉ bật khi AUTH_DEV_LOGIN=true)' })
  dangNhapDev(@Body() d: DangNhapDevDto) {
    return this.auth.dangNhapDev(d.email, d.full_name);
  }

  @CongKhai()
  @Post('auth/refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Đổi refresh token lấy access token mới' })
  lamMoi(@Body() d: LamMoiDto) {
    return this.auth.lamMoi(d.refresh_token);
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'UC-02 Hồ sơ, quyền mượn/in, trạng thái đồng ý dữ liệu' })
  me(@NguoiDung() u: AuthUser) {
    return this.hoSo.hoSo(u);
  }

  @ApiBearerAuth()
  @Post('me/consents')
  @ApiOperation({ summary: 'UC-02 Đồng ý thu thập dữ liệu theo phiên bản hiện hành' })
  dongY(@NguoiDung() u: AuthUser, @Body() d: DongYDto) {
    return this.hoSo.dongY(u.id, d.consent_version);
  }

  @ApiBearerAuth()
  @Post('me/qr-token')
  @ApiOperation({ summary: 'UC-03 Lấy QR động thay thẻ (hết hạn sau QR_TOKEN_TTL_SECONDS, dùng một lần)' })
  qr(@NguoiDung() u: AuthUser) {
    return this.hoSo.taoQr(u.id);
  }

  @ApiBearerAuth()
  @Get('campuses/current')
  @ApiOperation({ summary: 'Cơ sở theo Wi-Fi thư viện đang kết nối (app tự điền cơ sở, null nếu ngoài thư viện)' })
  coSoHienTai(@Req() req: any) {
    return this.hoSo.coSoTheoMang(req.ip);
  }

  @ApiBearerAuth()
  @Get('campuses')
  @ApiOperation({ summary: 'Danh sách cơ sở' })
  coSo() {
    return this.hoSo.dsCoSo();
  }
}
