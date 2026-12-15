import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

export class DangKyAgentDto {
  @ApiProperty() @IsUUID() campus_id: string;
  @ApiProperty({ example: 'Agent CS1 tầng 1' }) @IsString() @Length(1, 100) name: string;
}

export class MaCucBoDto {
  @ApiProperty({ description: 'Ít nhất 8 ký tự, gồm chữ và số. Người giữ mã do quản trị chỉ định.' }) @IsString() @Length(8, 100) code: string;
}

export class MayInDto {
  @ApiProperty() @IsUUID() agent_id: string;
  @ApiProperty({ example: 'Tầng 1 · Máy 01' }) @IsString() @Length(1, 100) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) vendor?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) model?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) firmware?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_user_auth?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_copy_count?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_color?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_a3?: boolean;
}

export class SuaMayInDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() firmware?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_color?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() supports_a3?: boolean;
  @ApiPropertyOptional({ enum: ['READY', 'DISABLED'] }) @IsOptional() @IsIn(['READY', 'DISABLED']) status?: string;
}

export class BatSuCoDto {
  @ApiProperty({ enum: ['ALL', 'CAMPUS'] }) @IsIn(['ALL', 'CAMPUS']) scope: 'ALL' | 'CAMPUS';
  @ApiPropertyOptional() @IsOptional() @IsUUID() campus_id?: string;
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
  @ApiPropertyOptional({ example: 20 }) @IsOptional() @IsInt() @Min(1) @Max(500) per_user_sheet_limit?: number;
  @ApiPropertyOptional({ example: 4 }) @IsOptional() @IsInt() @Min(1) @Max(24) duration_hours?: number;
}

export class TrangThaiMayDto {
  @ApiProperty() @IsUUID() id: string;
  @ApiProperty({ enum: ['READY', 'BUSY', 'ERROR', 'OFFLINE'] }) @IsIn(['READY', 'BUSY', 'ERROR', 'OFFLINE']) status: string;
}

export class HeartbeatDto {
  @ApiPropertyOptional({ example: '0.3.1' }) @IsOptional() @IsString() @MaxLength(30) version?: string;
  @ApiPropertyOptional({ type: [TrangThaiMayDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => TrangThaiMayDto)
  printers?: TrangThaiMayDto[];
}

export class NhanDienDto {
  @ApiPropertyOptional({ description: 'Mã thẻ từ/NFC/mã vạch' }) @IsOptional() @IsString() @MaxLength(100) card_value?: string;
  @ApiPropertyOptional({ description: 'Nội dung QR động SLQR1.xxx' }) @IsOptional() @IsString() @MaxLength(200) qr_payload?: string;
}

export class NhaLenhDto {
  @ApiProperty() @IsUUID() printer_id: string;
  @ApiProperty({ description: 'Người vừa xác thực tại máy' }) @IsUUID() user_id: string;
}

export class SuKienDto {
  @ApiProperty({ description: 'Agent sinh, duy nhất' }) @IsString() @Length(1, 100) event_id: string;
  @ApiProperty() @IsUUID() job_id: string;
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

export class NapTaiMayDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1000) amount?: number;
}

export class InSuCoDto {
  @ApiProperty() @IsString() @Length(1, 100) event_id: string;
  @ApiPropertyOptional() @IsOptional() @IsString() student_code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() card_value?: string;
  @ApiProperty() @IsInt() @Min(0) sheets: number;
  @ApiPropertyOptional({ description: 'Giá gốc nếu tính tiền bình thường' }) @IsOptional() @IsInt() @Min(0) original_value?: number;
  @ApiProperty() @IsDateString() occurred_at: string;
}

export class DotSuCoDto {
  @ApiProperty({ description: 'Mã agent tự sinh khi bật bằng mã cục bộ' }) @IsString() @Length(1, 60) local_id: string;
  @ApiProperty() @IsDateString() started_at: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() ended_at?: string;
  @ApiProperty() @IsString() @Length(1, 500) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) per_user_sheet_limit?: number;
  @ApiProperty({ type: [InSuCoDto] })
  @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => InSuCoDto)
  prints: InSuCoDto[];
}

export class DongBoSuCoDto {
  @ApiProperty({ type: [DotSuCoDto] })
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => DotSuCoDto)
  incidents: DotSuCoDto[];
}
