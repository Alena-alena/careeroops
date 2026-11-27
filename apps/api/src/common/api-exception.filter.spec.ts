import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { toBody } from './api-exception.filter.js';

describe('toBody', () => {
  it('turns a plain Nest error into { code, message, requestId }', () => {
    expect(toBody(new NotFoundException('Job 7 not found'), 'r1')).toEqual([
      404,
      { code: 'not_found', message: 'Job 7 not found', requestId: 'r1' },
    ]);
  });

  it('keeps the fields a thrower added and its own code', () => {
    const err = new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'duplicate_source',
      message: 'This board is already a source',
      sourceId: 3,
    });
    expect(toBody(err, 'r1')[1]).toEqual({
      code: 'duplicate_source',
      message: 'This board is already a source',
      sourceId: 3,
      requestId: 'r1',
    });
  });

  it('joins validation messages and keeps them as details', () => {
    const err = new BadRequestException(['link: Required', 'limit: Too big']);
    expect(toBody(err, 'r1')[1]).toEqual({
      code: 'validation_failed',
      message: 'link: Required; limit: Too big',
      details: ['link: Required', 'limit: Too big'],
      requestId: 'r1',
    });
  });

  it('keeps the health body of a 503', () => {
    const err = new ServiceUnavailableException({
      status: 'error',
      api: 'ok',
      db: 'down',
    });
    expect(toBody(err, 'r1')[1]).toMatchObject({
      db: 'down',
      code: 'unavailable',
    });
  });

  it('hides the details of an unexpected error', () => {
    expect(toBody(new Error('password=secret'), 'r1')).toEqual([
      500,
      {
        code: 'internal_error',
        message: 'Something went wrong on our side',
        requestId: 'r1',
      },
    ]);
  });
});
