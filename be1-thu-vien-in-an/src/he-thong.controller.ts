import { Controller, Get, HttpCode, Inject, NotFoundException, Param, Put, Req, Res } from '@nestjs/common';
import { ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Db } from './chung/db';
import { KHO_FILE, KhoFile } from './chung/luu-tru/kho-file';
import { CongKhai } from './chung/xac-thuc/nguoi-dung';

@ApiTags('Hệ thống')
@Controller()
export class HealthController {
  constructor(private readonly db: Db) {}

  @CongKhai()
  @Get('health')
  async health() {
    await this.db.one('SELECT 1');
    return { status: 'ok', service: 'be1', time: new Date() };
  }
}

/** Chỉ bật khi STORAGE_MODE=memory: giả lập URL tải lên/tải về của S3 cho dev */
@ApiExcludeController()
@CongKhai()
@Controller('dev-storage')
export class DevStorageController {
  constructor(@Inject(KHO_FILE) private readonly kho: KhoFile) {}

  @Put(':key')
  @HttpCode(200)
  async put(@Param('key') key: string, @Req() req: Request) {
    const body = req.body as Buffer;
    await this.kho.ghi(key, Buffer.isBuffer(body) ? body : Buffer.from(''), req.headers['content-type'] ?? 'application/octet-stream');
    return { ok: true };
  }

  @Get(':key')
  async get(@Param('key') key: string, @Res() res: Response) {
    const data = await this.kho.doc(key);
    if (!data) throw new NotFoundException();
    res.setHeader('content-type', 'application/octet-stream');
    res.send(data);
  }
}
