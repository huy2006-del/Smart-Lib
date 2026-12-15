import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { loadConfig } from './chung/config';
import { taoApp, taoOpenApi } from './tao-app';

async function bootstrap() {
  const cfg = loadConfig();
  const app = await taoApp();
  SwaggerModule.setup('docs', app, taoOpenApi(app));
  await app.listen(cfg.port);
  Logger.log(`BE 1 chạy tại http://localhost:${cfg.port} — tài liệu API: /docs`, 'Main');
}
bootstrap();
