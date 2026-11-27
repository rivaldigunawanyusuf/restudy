import { HttpException, HttpStatus } from '@nestjs/common';
import type { ErrorCode } from '@restudy/shared';

export class AppError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details: Record<string, unknown> = {},
  ) {
    super({ error: { code, message, details } }, status);
    this.message = message;
  }
}
