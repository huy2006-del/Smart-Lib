import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, Matches, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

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
  @ApiProperty({ enum: ['LIBRARIAN', 'ADMIN', 'SUPPORT_L2', 'ACCOUNTANT'] })
  @IsIn(['LIBRARIAN', 'ADMIN', 'SUPPORT_L2', 'ACCOUNTANT'])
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

export class MaXacThucDto {
  @ApiProperty({ example: '123456', description: 'Mã 6 số trong ứng dụng xác thực' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Mã gồm 6 chữ số' })
  code: string;
}

export class YeuCauDuLieuDto {
  @ApiProperty({ enum: ['DELETE'], description: 'Xóa dữ liệu cá nhân (ẩn danh hóa tài khoản)' })
  @IsIn(['DELETE'])
  kind: 'DELETE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class XuLyYeuCauDto {
  @ApiProperty() @IsBoolean() approve: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class KhoaTaiKhoanDto {
  @ApiProperty({ description: 'Lý do khóa/mở khóa thủ công' }) @IsString() @Length(3, 500) reason: string;
}

export class MangCoSoDto {
  @ApiProperty({ example: ['113.161.50.0/24', '10.20.0.0/16'], description: 'Dải IP Wi-Fi thư viện của cơ sở (IPv4/CIDR). Rỗng = không giới hạn' })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  cidrs: string[];
}
