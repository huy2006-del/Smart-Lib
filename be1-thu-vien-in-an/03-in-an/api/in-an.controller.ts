import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ChongTrung } from '../../src/chung/chong-trung';
import { Db } from '../../src/chung/db';
import { khongTimThay } from '../../src/chung/loi';
import { AuthUser, CanVaiTro, ChoDichVu, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { LenhInService } from '../domain/lenh-in.service';
import { MienPhiService } from '../domain/mien-phi.service';
import { TepInService } from '../domain/tep-in.service';
import { HoanTienService } from '../domain/hoan-tien.service';
import { HoanTienDto, KetQuaThanhToanDto, KhoiTaoTepDto, LoiThanhToanDto, TaoLenhDto, TuyChonInDto } from './dto';

@ApiTags('03 In ấn – bạn đọc')
@ApiBearerAuth()
@Controller()
export class InAnController {
  constructor(
    private readonly tep: TepInService,
    private readonly lenh: LenhInService,
    private readonly mienPhi: MienPhiService,
    private readonly db: Db,
  ) {}

  @Post('print-files')
  @ApiOperation({ summary: 'UC-11 Xin URL tải file lên (PUT thẳng lên kho S3)' })
  khoiTao(@NguoiDung() u: AuthUser, @Body() d: KhoiTaoTepDto) {
    return this.tep.khoiTao(u, d);
  }

  @Post('print-files/:id/complete')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-11 Báo đã tải xong; BE kiểm tra, quét virus, chuyển PDF, đếm trang' })
  hoanTat(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tep.hoanTat(u, id);
  }

  @Get('print-files/:id')
  @ApiOperation({ summary: 'Trạng thái xử lý file (PROCESSING → READY / REJECTED), số trang' })
  tepChiTiet(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tep.chiTiet(u, id);
  }

  @Get('print-files/:id/preview')
  @ApiOperation({ summary: 'URL tạm xem trước bản PDF (chỉ chủ file)' })
  xemTruoc(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.tep.xemTruoc(u, id);
  }

  @Post('print-jobs/quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-12 Xem giá: tách phần miễn phí và phần trả tiền, giá chốt trong 15 phút' })
  baoGia(@NguoiDung() u: AuthUser, @Body() d: TuyChonInDto) {
    return this.lenh.baoGia(u, d);
  }

  @Post('print-jobs')
  @ChongTrung()
  @ApiOperation({
    summary: 'UC-13 Gửi lệnh (SQ-03). PER_JOB: trả về payment (link MoMo, nội dung VietQR) để trả tiền lệnh. WALLET: giữ tiền ví, 402 nếu thiếu',
  })
  tao(@NguoiDung() u: AuthUser, @Body() d: TaoLenhDto) {
    return this.lenh.taoLenh(u, d.quote_id);
  }

  @Post('print-jobs/:id/retry-hold')
  @HttpCode(200)
  @ApiOperation({ summary: 'Chỉ chế độ WALLET: giữ lại tiền sau khi nạp thêm ví (lệnh HOLD_FAILED)' })
  giuLai(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.lenh.thuGiuLai(id, (j) => {
      if (j.user_id !== u.id) throw khongTimThay('lệnh in');
    });
  }

  @Get('me/print-jobs')
  @ApiOperation({ summary: 'UC-16 Theo dõi lệnh in của tôi' })
  @ApiQuery({ name: 'status', required: false })
  cuaToi(@NguoiDung() u: AuthUser, @Query('status') status?: string) {
    return this.lenh.cuaToi(u, status);
  }

  @Get('print-jobs/:id')
  @ApiOperation({ summary: 'Chi tiết lệnh in (theo id hoặc mã P-xxxxx), kèm sự kiện agent' })
  chiTiet(@NguoiDung() u: AuthUser, @Param('id') id: string) {
    return this.lenh.chiTiet(u, id);
  }

  @Post('print-jobs/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'UC-16 Hủy lệnh chưa in, nhả tiền và tờ miễn phí' })
  huy(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.lenh.huy(u, id);
  }

  @Get('me/free-quota')
  @ApiOperation({ summary: 'UC-18 Số tờ miễn phí tháng này' })
  async toMienPhi(@NguoiDung() u: AuthUser) {
    const user = await this.db.one('SELECT user_group FROM app_user WHERE id = $1', [u.id]);
    const q = await this.mienPhi.boDem(u.id, user.user_group);
    return { ...q, eligible: this.mienPhi.duocHuong(user.user_group) };
  }

  // ----- Nhân sự -----
  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT')
  @Get('admin/print-jobs')
  @ApiOperation({ summary: 'UC-32 Theo dõi lệnh in tại cơ sở (không có tên/nội dung file)' })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'user_id', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  dsQuanTri(
    @NguoiDung() u: AuthUser,
    @Query('campus_id', ParseUUIDPipe) campusId: string,
    @Query('status') status?: string,
    @Query('user_id') userId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.lenh.dsQuanTri(u, { campus_id: campusId, status, user_id: userId, from, to });
  }

  @CanVaiTro('LIBRARIAN', 'SUPPORT_L2')
  @Get('admin/print-jobs/stuck')
  @ApiOperation({ summary: 'Lệnh đã nhả quá 2 giờ chưa có kết quả từ máy in (cần kiểm tra)' })
  treo() {
    return this.lenh.dsLenhTreo();
  }
}

/** API nội bộ cho BE 2 (header X-Service-Token) */
@ApiTags('Nội bộ – BE 2 gọi')
@ChoDichVu()
@Controller('internal')
export class NoiBoController {
  constructor(
    private readonly lenh: LenhInService,
    private readonly hoanTien: HoanTienService,
    private readonly db: Db,
  ) {}

  @Get('users/:id')
  @ApiOperation({ summary: 'Nhóm và trạng thái người dùng (BE 2 cần biết ai đang in để tính giá)' })
  async user(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.db.one('SELECT id, student_code, email, full_name, user_group, status, home_campus_id FROM app_user WHERE id = $1', [id]);
    if (!u) throw khongTimThay('người dùng');
    return u;
  }

  @Get('print-jobs/:id')
  @ApiOperation({ summary: 'Thông tin lệnh in cho hoàn tiền / hỗ trợ (không có nội dung file)' })
  async job(@Param('id') id: string) {
    const j = await this.db.one('SELECT * FROM print_job WHERE id::text = $1 OR code = $1', [id]);
    if (!j) throw khongTimThay('lệnh in');
    const events = await this.db.many('SELECT event_id, event_type, sheets, detail, occurred_at FROM print_event WHERE job_id = $1 ORDER BY occurred_at', [j.id]);
    return { ...this.lenh.hienThi(j), user_id: j.user_id, hold_ref: j.hold_ref, payment_ref: j.payment_ref, settlement: j.settlement, events };
  }

  @Post('payments/print-jobs/:id/succeeded')
  @HttpCode(200)
  @ApiOperation({ summary: 'SQ-05 BE 2 báo đã nhận tiền lệnh in (sau khi kiểm chữ ký IPN). Lệnh chuyển sang HELD, chờ nhả tại máy' })
  daTra(@Param('id', ParseUUIDPipe) id: string, @Body() d: KetQuaThanhToanDto) {
    return this.lenh.daThanhToan(id, d.payment_ref, d.amount);
  }

  @Post('payments/print-jobs/:id/failed')
  @HttpCode(200)
  @ApiOperation({ summary: 'BE 2 báo thanh toán thất bại hoặc bị hủy: hủy lệnh, nhả tờ miễn phí' })
  loiTra(@Param('id', ParseUUIDPipe) id: string, @Body() d: LoiThanhToanDto) {
    return this.lenh.thanhToanLoi(id, d.payment_ref);
  }

  @Get('print-jobs/:id/refund-check')
  @ApiOperation({ summary: 'SQ-07 Xem trước hoàn tiền: hạn mức theo bạn đọc, log lỗi máy in, có cần quản trị duyệt' })
  kiemTraHoan(@Param('id', ParseUUIDPipe) id: string, @Query('requested_by', ParseUUIDPipe) requestedBy: string, @Query('amount') amount?: string) {
    return this.hoanTien.kiemTra(id, requestedBy, amount ? +amount : undefined);
  }

  @Post('print-jobs/:id/refunds')
  @HttpCode(200)
  @ApiOperation({ summary: 'SQ-07 Ghi nhận hoàn tiền in lỗi (một lần mỗi lệnh, tối đa số đã trừ) và hoàn tờ miễn phí. BE 2 chuyển tiền' })
  hoan(@Param('id', ParseUUIDPipe) id: string, @Body() d: HoanTienDto) {
    return this.hoanTien.ghiNhan(id, d);
  }
}
