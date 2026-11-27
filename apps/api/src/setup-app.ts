import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { requestId } from './common/request-id.js';

// App-wide settings shared by main.ts and the e2e tests,
// so tests hit the same routes as the running app.
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  // Before everything else, so even a 404 for an unknown route has an id
  app.use(requestId);
  // Validates every @Body({ schema }) / @Param / @Query that has a schema
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Every error becomes { code, message, requestId }
  app.useGlobalFilters(new ApiExceptionFilter(app.get(HttpAdapterHost)));
}
