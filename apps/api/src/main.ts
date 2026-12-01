import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { passwordGate, serveWeb } from './common/web-host.js';
import type { Env } from './config/env.js';
import { setupApp } from './setup-app.js';

async function bootstrap() {
  // Startup lines wait for pino instead of going out in Nest's own format
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigService<Env, true>);
  // A deployed copy: the password first, before any file or route
  const password = config.get('APP_PASSWORD', { infer: true });
  if (password) app.use(passwordGate(password));
  setupApp(app);
  const webDir = config.get('WEB_DIR', { infer: true });
  if (webDir) serveWeb(app, webDir);
  app.enableShutdownHooks();
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
