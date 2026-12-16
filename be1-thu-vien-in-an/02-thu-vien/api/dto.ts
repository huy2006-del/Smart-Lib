import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

export class MuonDto {
  @ApiProperty({ example: '0100500000', description: 'Mã vạch trên sách' })
  @IsString()
  @Length(1, 50)
  barcode: string;

  @ApiPropertyOptional({ description: 'Không cần gửi: BE 1 tự nhận cơ sở theo Wi-Fi thư viện. Chỉ dùng khi dev chưa cấu hình dải IP' })
  @IsOptional()
  @IsUUID()
  campus_id?: string;
}

export class TraTaiQuayDto {
  @ApiProperty({ example: '0100500000', description: 'Mã vạch trên sách' })
  @IsString()
  @Length(1, 50)
  barcode: string;

  @ApiProperty({ description: 'Cơ sở của quầy' })
  @IsUUID()
  campus_id: string;
}

export class MuonTaiQuayDto {
  @ApiProperty({ example: '0100500000', description: 'Mã vạch trên sách' })
  @IsString()
  @Length(1, 50)
  barcode: string;

  @ApiProperty({ description: 'Cơ sở của quầy' })
  @IsUUID()
  campus_id: string;

  @ApiProperty({ description: 'Mã số SV hoặc mã thẻ từ/NFC/mã vạch' })
  @IsString()
  @Length(1, 100)
  reader: string;
}

export class DatTruocDto {
  @ApiProperty()
  @IsUUID()
  title_id: string;

  @ApiProperty({ description: 'Cơ sở nhận sách' })
  @IsUUID()
  pickup_campus_id: string;
}

export class MienPhatDto {
  @ApiProperty()
  @IsString()
  @Length(3, 500)
  reason: string;
}

export class BaoMatDto {
  @ApiProperty({ enum: ['LOST', 'DAMAGED'] })
  @IsIn(['LOST', 'DAMAGED'])
  type: 'LOST' | 'DAMAGED';

  @ApiProperty({ description: 'Tiền đền (giá bìa + phí xử lý)' })
  @IsInt()
  @Min(0)
  amount: number;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  note: string;
}

export class BanSachNhapDto {
  @ApiProperty() @IsString() @Length(1, 50) barcode: string;
  @ApiProperty({ example: 'CS1' }) @IsString() campus_code: string;
  @ApiPropertyOptional() @IsOptional() @IsString() shelf_code?: string;
}

export class DauSachDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) isbn?: string;
  @ApiProperty() @IsString() @Length(1, 500) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() authors?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() publisher?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() pub_year?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() subject?: string;
  @ApiPropertyOptional({ enum: ['BOOK', 'THESIS', 'RARE'] }) @IsOptional() @IsIn(['BOOK', 'THESIS', 'RARE']) material_type?: 'BOOK' | 'THESIS' | 'RARE';
}

export class SuaDauSachDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) isbn?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 500) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() authors?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() publisher?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() pub_year?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() subject?: string;
  @ApiPropertyOptional({ enum: ['BOOK', 'THESIS', 'RARE'] }) @IsOptional() @IsIn(['BOOK', 'THESIS', 'RARE']) material_type?: 'BOOK' | 'THESIS' | 'RARE';
}

export class DauSachNhapDto extends DauSachDto {
  @ApiPropertyOptional({ type: [BanSachNhapDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BanSachNhapDto)
  copies?: BanSachNhapDto[];
}

export class NhapHangLoatDto {
  @ApiProperty({ type: [DauSachNhapDto] })
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => DauSachNhapDto)
  items: DauSachNhapDto[];

  @ApiPropertyOptional({ description: 'true: chỉ kiểm tra chất lượng dữ liệu, không ghi' })
  @IsOptional()
  @IsBoolean()
  dry_run?: boolean;
}

export class BanSachDto {
  @ApiProperty() @IsUUID() title_id: string;
  @ApiProperty() @IsString() @Length(1, 50) barcode: string;
  @ApiProperty() @IsUUID() campus_id: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) shelf_code?: string;
}

export class ChuyenKeDto {
  @ApiProperty() @IsString() @Length(1, 30) shelf_code: string;
}

export class ChinhSachDto {
  @ApiProperty({ enum: ['STUDENT', 'LECTURER', 'STAFF'] }) @IsIn(['STUDENT', 'LECTURER', 'STAFF']) user_group: string;
  @ApiProperty({ enum: ['BOOK', 'THESIS', 'RARE'] }) @IsIn(['BOOK', 'THESIS', 'RARE']) material_type: string;
  @ApiProperty({ description: '0 = chỉ đọc tại chỗ' }) @IsInt() @Min(0) @Max(100) max_items: number;
  @ApiProperty() @IsInt() @Min(0) @Max(365) loan_days: number;
  @ApiProperty() @IsInt() @Min(0) @Max(10) max_renewals: number;
  @ApiProperty() @IsInt() @Min(0) @Max(365) renew_days: number;
  @ApiProperty() @IsInt() @Min(0) fine_per_day: number;
  @ApiProperty({ example: '2026-09-01' }) @IsDateString() effective_from: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() effective_to?: string;
}

export class KetThucChinhSachDto {
  @ApiProperty({ example: '2026-12-31' }) @IsDateString() effective_to: string;
}

export class GiaoDichOfflineDto {
  @ApiProperty({ description: 'UUID do web sinh lúc ghi tạm' }) @IsString() @Length(8, 64) client_txn_id: string;
  @ApiProperty({ enum: ['BORROW', 'RETURN'] }) @IsIn(['BORROW', 'RETURN']) type: 'BORROW' | 'RETURN';
  @ApiPropertyOptional({ description: 'Mã số SV hoặc mã thẻ (bắt buộc với BORROW)' }) @IsOptional() @IsString() reader?: string;
  @ApiProperty() @IsString() @Length(1, 50) barcode: string;
  @ApiProperty() @IsDateString() occurred_at: string;
}

export class DongBoOfflineDto {
  @ApiProperty() @IsUUID() campus_id: string;

  @ApiProperty({ type: [GiaoDichOfflineDto] })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => GiaoDichOfflineDto)
  transactions: GiaoDichOfflineDto[];
}

export class GiaiQuyetDto {
  @ApiProperty() @IsString() @Length(1, 1000) resolution: string;
}
