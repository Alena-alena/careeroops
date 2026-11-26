import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';

// App-wide settings shared by main.ts and the e2e tests,
// so tests hit the same routes as the running app.
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  // Validates every @Body({ schema }) / @Param / @Query that has a schema
  app.useGlobalPipes(new StandardSchemaValidationPipe());
}
