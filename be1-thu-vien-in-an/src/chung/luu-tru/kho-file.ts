/** Kho file chuẩn S3 (BRD 10.1). File in được mã hóa phía server và tự xóa sau khi in. */
export interface KhoFile {
  /** URL tạm để client PUT file lên trực tiếp */
  urlTaiLen(key: string, contentType: string, ttlSeconds?: number): Promise<string>;
  /** URL tạm để agent tải PDF về in */
  urlTaiVe(key: string, ttlSeconds?: number): Promise<string>;
  doc(key: string): Promise<Buffer | null>;
  ghi(key: string, data: Buffer, contentType: string): Promise<void>;
  xoa(key: string): Promise<void>;
}

export const KHO_FILE = Symbol('KHO_FILE');
