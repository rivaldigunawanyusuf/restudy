import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, type UserRole } from '@restudy/shared';
import { AppError } from '../../common/errors/app-error';
import type { AuthenticatedUser } from '../auth.types';
import { ROLES_KEY } from '../decorators/auth.decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required.', HttpStatus.UNAUTHORIZED);
    }

    if (!requiredRoles.includes(request.user.role)) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'You do not have permission to perform this action.',
        HttpStatus.FORBIDDEN,
        { requiredRoles },
      );
    }

    return true;
  }
}
