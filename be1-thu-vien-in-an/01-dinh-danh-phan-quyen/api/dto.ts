import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export class DangNhapGoogleDto {
  @ApiProperty({ description: 'ID token lấy từ Google Sign-In trên app/web' })
  @IsString()
  id_token: string;
}

export class DangNhapDevDto {
  @ApiProperty({ example: 'anh.nm22@truong.edu.vn' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  full_name?: string;
}

export class LamMoiDto {
  @ApiProperty()
  @IsString()
  refresh_token: string;
}

export class DongYDto {
  @ApiProperty({ example: '2026-09' })
  @IsString()
  @Length(1, 20)
  consent_version: string;
}

export class ThemTheDto {
  @ApiProperty({ enum: ['MAGNETIC', 'NFC', 'BARCODE'] })
  @IsIn(['MAGNETIC', 'NFC', 'BARCODE'])
  card_type: string;

  @ApiProperty({ example: 'MG-0093381' })
  @IsString()
  @Length(1, 100)
  card_value: string;
}

export class DatNhanSuDto {
  @ApiProperty({ enum: ['LIBRARIAN', 'ADMIN', 'SUPPORT_L2'] })
  @IsIn(['LIBRARIAN', 'ADMIN', 'SUPPORT_L2'])
  role: string;

  @ApiProperty({ type: [String], description: 'Cơ sở được phép thao tác (thủ thư bắt buộc)' })
  @IsArray()
  @IsUUID('all', { each: true })
  campus_ids: string[];

  @ApiPropertyOptional({ type: [String], example: ['10.1.0.0/16'], description: 'Mạng được phép đăng nhập' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  allowed_networks?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  mfa_required?: boolean;
}

export class TaoCoSoDto {
  @ApiProperty({ example: 'CS1' })
  @IsString()
  @Length(1, 20)
  code: string;

  @ApiProperty({ example: 'Cơ sở 1 · Trung tâm' })
  @IsString()
  @Length(1, 200)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  is_pilot?: boolean;
}
