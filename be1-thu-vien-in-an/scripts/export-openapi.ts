/** Xuất tài liệu OpenAPI ra openapi.json để 3 FE làm song song bằng dữ liệu giả. Dùng: npm run openapi */
import { NestFactory } from '@nestjs/core';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../src/app.module';
import { cauHinhApp, taoOpenApi } from '../src/tao-app';

(async () => {
  process.env.SCHEDULER_ENABLED = 'false';
  const app = cauHinhApp(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  const doc = taoOpenApi(app);
  writeFileSync(join(__dirname, '..', 'openapi.json'), JSON.stringify(doc, null, 2));
  console.log(`Đã ghi openapi.json (${Object.keys(doc.paths).length} đường dẫn)`);
  await app.close();
})();
