import { ArgumentsHost, Catch, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Response } from 'express';

const PG_CODES: Record<string, { status: number; code: string; message: string }> = {
  '23505': { status: HttpStatus.CONFLICT, code: 'DUPLICATE_ENTRY', message: 'A record with this value already exists' },
  '23503': { status: HttpStatus.BAD_REQUEST, code: 'INVALID_REFERENCE', message: 'Referenced record does not exist' },
  '23502': { status: HttpStatus.BAD_REQUEST, code: 'NOT_NULL_VIOLATION', message: 'A required field is missing' },
  '23514': { status: HttpStatus.BAD_REQUEST, code: 'CHECK_VIOLATION', message: 'Value violates a check constraint' },
};

/**
 * Registered as a global filter in main.ts. Turns raw Postgres errors (which otherwise leak
 * as opaque 500s) into stable, documented error codes the frontend can branch on.
 */
@Catch()
export class QueryFailedFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(QueryFailedFilter.name);

  catch(exception: any, host: ArgumentsHost) {
    if (exception?.constructor?.name !== 'QueryFailedError') {
      super.catch(exception, host); // delegates to NestJS's default handler
      return;
    }

    this.logger.error(
      `QueryFailedError [${exception.code}]: ${exception.message}`,
      exception.query ? `Query: ${exception.query}` : undefined,
    );

    const response = host.switchToHttp().getResponse<Response>();
    const mapped = PG_CODES[exception.code] ?? {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'DATABASE_ERROR',
      message: 'An unexpected database error occurred',
    };

    response.status(mapped.status).json({ success: false, ...mapped });
  }
}
