import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ErrorCode } from '@restudy/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error';

interface PgErrorShape {
  code?: string;
  constraint?: string;
  detail?: string;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof AppError) {
      response.status(exception.getStatus()).json({
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
        },
      });
      return;
    }

    if (exception instanceof ZodError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        error: {
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Request validation failed.',
          details: { issues: exception.issues },
        },
      });
      return;
    }

    const pgError = exception as PgErrorShape;
    if (pgError?.code === '23P01') {
      response.status(HttpStatus.CONFLICT).json({
        error: {
          code: ErrorCode.POD_CONFLICT,
          message: 'Selected pod already has an overlapping active booking.',
          details: { constraint: pgError.constraint ?? 'no_overlapping_active_meets' },
        },
      });
      return;
    }

    if (pgError?.code === '23505' || pgError?.code === '23514') {
      response.status(HttpStatus.CONFLICT).json({
        error: {
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Database constraint violation.',
          details: { pgCode: pgError.code, constraint: pgError.constraint },
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const message =
        typeof raw === 'string'
          ? raw
          : ((raw as { message?: string | string[] }).message ?? exception.message);
      const code =
        status === HttpStatus.UNAUTHORIZED
          ? ErrorCode.UNAUTHORIZED
          : status === HttpStatus.FORBIDDEN
            ? ErrorCode.FORBIDDEN
            : status === HttpStatus.NOT_FOUND
              ? ErrorCode.NOT_FOUND
              : ErrorCode.VALIDATION_ERROR;

      response.status(status).json({
        error: {
          code,
          message: Array.isArray(message) ? message.join('; ') : String(message),
          details: {},
        },
      });
      return;
    }

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: ErrorCode.INTERNAL_ERROR,
        message: 'Unexpected internal server error.',
        details: {},
      },
    });
  }
}
