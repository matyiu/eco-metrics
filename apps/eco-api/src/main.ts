import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  const port = Number(process.env['ECO_API_PORT'] ?? 3002);
  const corsOrigin = process.env['ECO_API_CORS_ORIGIN'] ?? 'http://localhost:3000';

  const app = await NestFactory.create(AppModule);
  app.enableCors({
    origin: corsOrigin.split(',').map((origin) => origin.trim()),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Client-Id'],
  });
  app.enableShutdownHooks();

  await app.listen(port);
  console.log(`[eco-api] listening on http://localhost:${port}`);
}

void bootstrap();
