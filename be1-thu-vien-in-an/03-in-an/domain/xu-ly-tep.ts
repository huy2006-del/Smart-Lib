import { Logger } from '@nestjs/common';
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { connect } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';

export type LoaiTep = 'pdf' | 'png' | 'jpg' | 'docx' | 'doc';

export const LOAI_CHO_PHEP: Record<string, LoaiTep> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
};

/** Nhận diện loại file theo byte đầu (không tin phần mở rộng/khai báo của client). */
export function nhanDienLoai(buf: Buffer): LoaiTep | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return 'docx';
  if (buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'doc';
  return null;
}

/** Quét virus qua clamd (lệnh INSTREAM). Trả 'CLEAN' | 'INFECTED'. */
export function quetVirus(buf: Buffer, host: string, port: number): Promise<'CLEAN' | 'INFECTED'> {
  return new Promise((resolve, reject) => {
    const sock = connect(port, host);
    let out = '';
    sock.setTimeout(30_000, () => sock.destroy(new Error('clamd timeout')));
    sock.on('connect', () => {
      sock.write('zINSTREAM\0');
      for (let i = 0; i < buf.length; i += 64 * 1024) {
        const chunk = buf.subarray(i, i + 64 * 1024);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4));
    });
    sock.on('data', (d) => (out += d.toString()));
    sock.on('end', () => resolve(/FOUND/.test(out) ? 'INFECTED' : 'CLEAN'));
    sock.on('error', reject);
  });
}

/** Ảnh → PDF một trang A4, giữ tỉ lệ, căn giữa. Ảnh nằm ngang thì xoay trang ngang. */
export async function anhSangPdf(buf: Buffer, loai: 'png' | 'jpg'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const img = loai === 'png' ? await doc.embedPng(buf) : await doc.embedJpg(buf);
  const A4: [number, number] = img.width > img.height ? [842, 595] : [595, 842];
  const page = doc.addPage(A4);
  const margin = 18;
  const scale = Math.min((A4[0] - 2 * margin) / img.width, (A4[1] - 2 * margin) / img.height, 1e9);
  const w = img.width * scale;
  const h = img.height * scale;
  page.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
  return Buffer.from(await doc.save());
}

/** Word → PDF bằng LibreOffice headless. */
export async function wordSangPdf(buf: Buffer, loai: 'docx' | 'doc', sofficeBin: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'slconv-'));
  try {
    const input = join(dir, `in.${loai}`);
    await writeFile(input, buf);
    await new Promise<void>((resolve, reject) =>
      execFile(sofficeBin, ['--headless', '--convert-to', 'pdf', '--outdir', dir, input], { timeout: 120_000 }, (err) => (err ? reject(err) : resolve())),
    );
    return await readFile(join(dir, 'in.pdf'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function demTrangPdf(buf: Buffer): Promise<number> {
  const doc = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false });
  return doc.getPageCount();
}

export class LoiXuLyTep extends Error {
  constructor(public readonly reason: string) {
    super(reason);
  }
}

/**
 * Đường ống xử lý (SQ-03): kiểm tra loại → quét virus → chuyển PDF → đếm trang.
 */
export async function xuLyTep(
  buf: Buffer,
  khaiBao: string,
  opt: { clamavHost?: string; clamavPort?: number; sofficeBin?: string; log?: Logger },
): Promise<{ pdf: Buffer; pageCount: number; scan: 'CLEAN' | 'SKIPPED' }> {
  const thucTe = nhanDienLoai(buf);
  const kyVong = LOAI_CHO_PHEP[khaiBao];
  if (!thucTe || !kyVong || thucTe !== kyVong) throw new LoiXuLyTep('FILE_TYPE_MISMATCH');

  let scan: 'CLEAN' | 'SKIPPED' = 'SKIPPED';
  if (opt.clamavHost) {
    const r = await quetVirus(buf, opt.clamavHost, opt.clamavPort ?? 3310);
    if (r === 'INFECTED') throw new LoiXuLyTep('INFECTED');
    scan = 'CLEAN';
  } else {
    opt.log?.warn('Chưa cấu hình CLAMAV_HOST, bỏ qua quét virus (chỉ chấp nhận khi dev)');
  }

  let pdf: Buffer;
  if (thucTe === 'pdf') pdf = buf;
  else if (thucTe === 'png' || thucTe === 'jpg') pdf = await anhSangPdf(buf, thucTe);
  else {
    if (!opt.sofficeBin) throw new LoiXuLyTep('CONVERTER_NOT_CONFIGURED');
    pdf = await wordSangPdf(buf, thucTe, opt.sofficeBin);
  }
  let pageCount: number;
  try {
    pageCount = await demTrangPdf(pdf);
  } catch {
    throw new LoiXuLyTep('PDF_UNREADABLE');
  }
  if (pageCount < 1) throw new LoiXuLyTep('PDF_EMPTY');
  return { pdf, pageCount, scan };
}
