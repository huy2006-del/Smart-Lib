import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { raw } from 'express';
import { AppModule } from './app.module';

/** Cấu hình dùng chung cho chạy thật, test e2e và xuất OpenAPI */
export function cauHinhApp(app: INestApplication) {
  const ex = app as NestExpressApplication;
  ex.set('trust proxy', true);
  ex.use('/dev-storage', raw({ type: '*/*', limit: '60mb' }));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors();
  app.enableShutdownHooks();
  return app;
}

export function taoOpenApi(app: INestApplication) {
  const cfg = new DocumentBuilder()
    .setTitle('Smart-Lib BE 1 – Thư viện lõi và In ấn')
    .setDescription('API cho FE Android, iOS, Web quản trị và agent tại cơ sở. Lỗi trả dạng { code, message, details }.')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, cfg);
}

export async function taoApp() {
  const app = await NestFactory.create(AppModule, { bodyParser: true });
  return cauHinhApp(app);
}
