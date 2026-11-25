import type { INestApplication } from '@nestjs/common';

// App-wide settings shared by main.ts and the e2e tests,
// so tests hit the same routes as the running app.
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
}
