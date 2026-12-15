import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export class KhoiTaoTepDto {
  @ApiProperty({ example: 'BaoCao_TTCS_Nhom5.pdf' }) @IsString() @Length(1, 300) original_name: string;
  @ApiProperty({ example: 'application/pdf', description: 'PDF, docx, doc, image/jpeg, image/png' }) @IsString() content_type: string;
  @ApiProperty({ example: 1048576 }) @IsInt() @Min(1) size_bytes: number;
  @ApiPropertyOptional({ enum: ['UPLOAD', 'CAMERA', 'GOOGLE_DRIVE'] }) @IsOptional() @IsIn(['UPLOAD', 'CAMERA', 'GOOGLE_DRIVE']) source?: string;
}

export class TuyChonInDto {
  @ApiProperty() @IsUUID() file_id: string;
  @ApiProperty({ description: 'Cơ sở sẽ đến in' }) @IsUUID() campus_id: string;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(100) copies: number;
  @ApiProperty({ enum: ['A4', 'A3'] }) @IsIn(['A4', 'A3']) paper_size: 'A4' | 'A3';
  @ApiProperty({ enum: ['BW', 'COLOR'] }) @IsIn(['BW', 'COLOR']) color: 'BW' | 'COLOR';
  @ApiProperty() @IsBoolean() duplex: boolean;
  @ApiPropertyOptional({ example: '1-3,5' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[\d,\s-]*$/, { message: 'page_range chỉ gồm số, dấu phẩy, gạch ngang' })
  page_range?: string;
}

export class TaoLenhDto {
  @ApiProperty({ description: 'quote_id lấy từ POST /print-jobs/quote' }) @IsUUID() quote_id: string;
}

export class KetQuaThanhToanDto {
  @ApiProperty({ description: 'Mã thanh toán BE 2 đã trả khi tạo lệnh' }) @IsString() @Length(1, 100) payment_ref: string;
  @ApiProperty() @IsInt() @Min(0) amount: number;
}

export class LoiThanhToanDto {
  @ApiProperty() @IsString() @Length(1, 100) payment_ref: string;
}

export class HoanTienDto {
  @ApiPropertyOptional({ description: 'Bỏ trống = toàn bộ số đã trừ của lệnh' }) @IsOptional() @IsInt() @Min(0) amount?: number;
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
  @ApiProperty({ description: 'Thủ thư đề xuất' }) @IsUUID() requested_by: string;
  @ApiPropertyOptional({ description: 'Quản trị duyệt (bắt buộc khi vượt hạn mức hoặc không có log lỗi)' }) @IsOptional() @IsUUID() approved_by?: string;
}
