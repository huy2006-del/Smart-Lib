import { PDFDocument } from 'pdf-lib';
import { LoiXuLyTep, nhanDienLoai, xuLyTep } from '../domain/xu-ly-tep';

async function pdf(pages: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  return Buffer.from(await d.save());
}
// PNG 1x1 hợp lệ
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Đường ống xử lý file', () => {
  it('nhận diện theo byte đầu', async () => {
    expect(nhanDienLoai(await pdf(1))).toBe('pdf');
    expect(nhanDienLoai(PNG)).toBe('png');
    expect(nhanDienLoai(Buffer.from('hello'))).toBeNull();
  });
  it('PDF: đếm trang', async () => {
    const r = await xuLyTep(await pdf(7), 'application/pdf', {});
    expect(r.pageCount).toBe(7);
    expect(r.scan).toBe('SKIPPED');
  });
  it('ảnh → PDF 1 trang', async () => {
    const r = await xuLyTep(PNG, 'image/png', {});
    expect(r.pageCount).toBe(1);
  });
  it('khai báo PDF nhưng thực ra là file khác → từ chối', async () => {
    await expect(xuLyTep(PNG, 'application/pdf', {})).rejects.toEqual(new LoiXuLyTep('FILE_TYPE_MISMATCH'));
  });
  it('Word khi chưa cấu hình LibreOffice → từ chối rõ lý do', async () => {
    const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(10)]);
    await expect(xuLyTep(docx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', {})).rejects.toEqual(
      new LoiXuLyTep('CONVERTER_NOT_CONFIGURED'),
    );
  });
});
