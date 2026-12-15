import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

export class BatSuCoDto {
  @ApiProperty({ enum: ['ALL', 'CAMPUS'] }) @IsIn(['ALL', 'CAMPUS']) scope: 'ALL' | 'CAMPUS';
  @ApiPropertyOptional() @IsOptional() @IsUUID() campus_id?: string;
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
  @ApiPropertyOptional({ example: 20 }) @IsOptional() @IsInt() @Min(1) @Max(500) per_user_sheet_limit?: number;
  @ApiPropertyOptional({ example: 4 }) @IsOptional() @IsInt() @Min(1) @Max(24) duration_hours?: number;
}

export class NhaTaiMayDto {
  @ApiProperty({ description: 'Nội dung mã QR cố định dán trên máy in, ví dụ SLP1.CS1-T1-01', example: 'SLP1.CS1-T1-01' })
  @IsString() @Length(3, 100) printer_qr: string;
  @ApiPropertyOptional({ description: 'Chỉ nhả các lệnh này. Bỏ trống: nhả mọi lệnh đã trả tiền tại cơ sở của máy' })
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) job_ids?: string[];
}

export class SuKienDto {
  @ApiProperty({ description: 'Agent sinh, duy nhất' }) @IsString() @Length(1, 100) event_id: string;
  @ApiProperty() @IsUUID() job_id: string;
  @ApiPropertyOptional({ description: 'Máy báo sự kiện (mã ở BE 2)' }) @IsOptional() @IsString() @MaxLength(64) printer_id?: string;
  @ApiProperty({ enum: ['RELEASED', 'PROGRESS', 'JAM', 'OUT_OF_TONER', 'ERROR', 'DONE'] })
  @IsIn(['RELEASED', 'PROGRESS', 'JAM', 'OUT_OF_TONER', 'ERROR', 'DONE'])
  event_type: 'RELEASED' | 'PROGRESS' | 'JAM' | 'OUT_OF_TONER' | 'ERROR' | 'DONE';
  @ApiProperty({ description: 'Số tờ đã in tính đến sự kiện này (bộ đếm máy)' }) @IsInt() @Min(0) sheets: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) detail?: string;
  @ApiProperty() @IsDateString() occurred_at: string;
}

export class GuiSuKienDto {
  @ApiProperty({ type: [SuKienDto] })
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SuKienDto)
  events: SuKienDto[];
}
