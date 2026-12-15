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
