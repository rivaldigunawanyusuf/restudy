import type { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { loadEnv } from './config/env';

export function configureApp(app: INestApplication): void {
  const env = loadEnv();
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useWebSocketAdapter(new IoAdapter(app));
  app.enableCors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  });
}
