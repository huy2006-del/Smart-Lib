import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsInt, IsString, Length, Min } from 'class-validator';
import { ChoDichVu } from '../../src/chung/xac-thuc/nguoi-dung';
import { PhatService } from '../domain/phat.service';

class KetQuaThanhToanPhatDto {
  @ApiProperty() @IsString() @Length(1, 100) payment_ref: string;
  @ApiProperty() @IsInt() @Min(0) amount: number;
}

/** API nội bộ cho BE 2 (header X-Service-Token) */
@ApiTags('Nội bộ – BE 2 gọi')
@ChoDichVu()
@Controller('internal')
export class NoiBoThuVienController {
  constructor(private readonly phat: PhatService) {}

  @Post('payments/fines/:id/succeeded')
  @HttpCode(200)
  @ApiOperation({ summary: 'SQ-11 BE 2 báo đã nhận tiền phạt. Tích hợp thì BE 1 báo lại phần mềm thư viện (SIP2 Fee Paid)' })
  daTra(@Param('id', ParseUUIDPipe) id: string, @Body() d: KetQuaThanhToanPhatDto) {
    return this.phat.daThanhToan(id, d.payment_ref, d.amount);
  }
}
