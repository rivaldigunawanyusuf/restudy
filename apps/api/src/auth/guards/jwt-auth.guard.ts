import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ErrorCode } from '@restudy/shared';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { loadEnv } from '../../config/env';
import type { AccessTokenPayload, AuthenticatedUser } from '../auth.types';
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY } from '../decorators/auth.decorators';

interface RequestWithAuth extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const isOptional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const authHeader = request.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      if (isOptional) {
        return true;
      }
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required.', HttpStatus.UNAUTHORIZED);
    }

    try {
      const env = loadEnv();
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: env.JWT_SECRET,
      });

      if (payload.type !== 'access') {
        throw new Error('Invalid token type.');
      }

      request.user = {
        id: payload.sub,
        email: payload.email,
        nim: payload.nim,
        fullName: payload.fullName,
        role: payload.role,
        gender: payload.gender,
      };
      return true;
    } catch {
      if (isOptional) {
        return true;
      }
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Access token is invalid or expired.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}
