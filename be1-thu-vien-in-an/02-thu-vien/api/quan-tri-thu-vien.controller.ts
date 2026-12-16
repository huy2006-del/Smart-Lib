import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthUser, CanVaiTro, NguoiDung } from '../../src/chung/xac-thuc/nguoi-dung';
import { BaoCaoService } from '../domain/bao-cao.service';
import { ChinhSachService } from '../domain/chinh-sach.service';
import { DanhMucService } from '../domain/danh-muc.service';
import { DongBoOfflineService } from '../domain/dong-bo-offline.service';
import { MuonTraService } from '../domain/muon-tra.service';
import { PhatService } from '../domain/phat.service';
import {
  BanSachDto, BaoMatDto, ChinhSachDto, ChuyenKeDto, DauSachDto, DongBoOfflineDto, GiaiQuyetDto, KetThucChinhSachDto, MienPhatDto, TraTaiQuayDto,
  MuonTaiQuayDto, NhapHangLoatDto, SuaDauSachDto,
} from './dto';
import { KhongTichHopGuard } from './khong-tich-hop.guard';

@ApiTags('02 Thư viện – thủ thư, quản trị')
@ApiBearerAuth()
@CanVaiTro('LIBRARIAN')
@Controller()
export class QuanTriThuVienController {
  constructor(
    private readonly danhMuc: DanhMucService,
    private readonly muonTra: MuonTraService,
    private readonly phat: PhatService,
    private readonly chinhSach: ChinhSachService,
    private readonly offline: DongBoOfflineService,
    private readonly baoCao: BaoCaoService,
  ) {}

  // ----- Quầy (UC-31) -----
  @Post('counter/loans')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-31 Mượn tại quầy' })
  muon(@NguoiDung() u: AuthUser, @Body() d: MuonTaiQuayDto) {
    return this.muonTra.muonTaiQuay(u, d.reader, d.barcode, d.campus_id);
  }

  @Post('counter/returns')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-31 Trả tại quầy' })
  tra(@NguoiDung() u: AuthUser, @Body() d: TraTaiQuayDto) {
    return this.muonTra.traTaiQuay(u, d.barcode, d.campus_id);
  }

  @Post('counter/sync')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-31 Đồng bộ lô giao dịch ghi tạm khi mất mạng (SQ-09)' })
  dongBo(@NguoiDung() u: AuthUser, @Body() d: DongBoOfflineDto) {
    return this.offline.dongBo(u, d.campus_id, d.transactions);
  }

  @Get('counter/conflicts')
  @ApiOperation({ summary: 'Giao dịch offline bị xung đột chờ xử lý tay' })
  xungDot(@NguoiDung() u: AuthUser, @Query('campus_id', ParseUUIDPipe) campusId: string) {
    return this.offline.dsXungDot(u, campusId);
  }

  @Post('counter/conflicts/:id/resolve')
  @ApiOperation({ summary: 'Đánh dấu đã xử lý xung đột' })
  giaiQuyet(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: GiaiQuyetDto) {
    return this.offline.giaiQuyet(u, id, d.resolution);
  }

  @Get('admin/loans')
  @ApiOperation({ summary: 'Theo dõi mượn/trả tại cơ sở' })
  @ApiQuery({ name: 'filter', required: false, enum: ['open', 'overdue', 'all'] })
  @ApiQuery({ name: 'user_id', required: false })
  dsMuon(
    @NguoiDung() u: AuthUser,
    @Query('campus_id', ParseUUIDPipe) campusId: string,
    @Query('filter') filter: 'open' | 'overdue' | 'all' = 'open',
    @Query('user_id') userId?: string,
  ) {
    return this.muonTra.dsTaiCoSo(u, campusId, filter, userId);
  }

  // ----- Danh mục (UC-30) -----
  @Post('admin/titles')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-30 Thêm đầu sách' })
  taoDauSach(@NguoiDung() u: AuthUser, @Body() d: DauSachDto, @Req() req: any) {
    return this.danhMuc.taoDauSach(u, d, req.ip);
  }

  @Patch('admin/titles/:id')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'Sửa đầu sách' })
  suaDauSach(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: SuaDauSachDto, @Req() req: any) {
    return this.danhMuc.suaDauSach(u, id, d, req.ip);
  }

  @Post('admin/copies')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'UC-30 Thêm bản sách với mã vạch' })
  taoBanSach(@NguoiDung() u: AuthUser, @Body() d: BanSachDto, @Req() req: any) {
    return this.danhMuc.taoBanSach(u, d, req.ip);
  }

  @Patch('admin/copies/:id/shelf')
  @ApiOperation({ summary: 'Chuyển kệ' })
  chuyenKe(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: ChuyenKeDto) {
    return this.danhMuc.chuyenKe(u, id, d.shelf_code);
  }

  @Post('admin/copies/:id/loss')
  @UseGuards(KhongTichHopGuard)
  @ApiOperation({ summary: 'Báo mất/hỏng sách đang mượn, phát sinh tiền đền' })
  baoMat(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: BaoMatDto, @Req() req: any) {
    return this.phat.baoMat(u, id, d.type, d.amount, d.note, req.ip);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/catalog/import')
  @ApiOperation({ summary: 'Nhập danh mục hàng loạt (cũng dùng để nạp bản xuất từ phần mềm thư viện khi tích hợp), dry_run để kiểm tra trước' })
  nhap(@NguoiDung() u: AuthUser, @Body() d: NhapHangLoatDto, @Req() req: any) {
    return this.danhMuc.nhapHangLoat(u, d.items, d.dry_run ?? true, req.ip);
  }

  // ----- Phạt -----
  @Post('admin/fines/:id/waive')
  @ApiOperation({ summary: 'Miễn phạt (thủ thư tối đa 20.000đ, lớn hơn cần quản trị)' })
  mien(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: MienPhatDto, @Req() req: any) {
    return this.phat.mien(u, id, d.reason, req.ip);
  }

  // ----- Chính sách (UC-41) -----
  @Get('admin/loan-policies')
  @ApiOperation({ summary: 'UC-41 Danh sách chính sách mượn trả' })
  dsChinhSach(@Query('active') active = 'true') {
    return this.chinhSach.ds(active !== 'false');
  }

  @CanVaiTro('ADMIN')
  @Post('admin/loan-policies')
  @ApiOperation({ summary: 'UC-41 Thêm chính sách (không chồng ngày hiệu lực)' })
  taoChinhSach(@NguoiDung() u: AuthUser, @Body() d: ChinhSachDto, @Req() req: any) {
    return this.chinhSach.tao(u, d, req.ip);
  }

  @CanVaiTro('ADMIN')
  @Post('admin/loan-policies/:id/end')
  @ApiOperation({ summary: 'UC-41 Kết thúc hiệu lực chính sách' })
  ketThuc(@NguoiDung() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() d: KetThucChinhSachDto, @Req() req: any) {
    return this.chinhSach.ketThuc(u, id, d.effective_to, req.ip);
  }

  // ----- Báo cáo -----
  @Get('admin/reports/library')
  @ApiOperation({ summary: 'Báo cáo thư viện: lượt mượn/trả, tỷ lệ qua app, quá hạn, sách mượn nhiều, phạt' })
  @ApiQuery({ name: 'campus_id', required: false })
  baoCaoTv(@NguoiDung() u: AuthUser, @Query('from') from: string, @Query('to') to: string, @Query('campus_id') campusId?: string) {
    return this.baoCao.thuVien(u, from, to, campusId || undefined);
  }
}
