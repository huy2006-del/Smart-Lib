import { KhoFile } from './kho-file';

/**
 * Kho file trong RAM cho dev/test. URL tải lên trỏ về chính BE 1 (/dev-storage/...)
 * để FE thử luồng tải file mà không cần MinIO.
 */
export class KhoFileBoNho implements KhoFile {
  readonly files = new Map<string, { data: Buffer; contentType: string }>();
  constructor(private readonly publicBase = 'http://localhost:3001') {}

  async urlTaiLen(key: string) {
    return `${this.publicBase}/dev-storage/${encodeURIComponent(key)}`;
  }
  async urlTaiVe(key: string) {
    return `${this.publicBase}/dev-storage/${encodeURIComponent(key)}`;
  }
  async doc(key: string) {
    return this.files.get(key)?.data ?? null;
  }
  async ghi(key: string, data: Buffer, contentType: string) {
    this.files.set(key, { data, contentType });
  }
  async xoa(key: string) {
    this.files.delete(key);
  }
}
