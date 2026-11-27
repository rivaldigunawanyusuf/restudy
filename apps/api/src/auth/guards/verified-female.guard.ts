import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, Gender } from '@restudy/shared';
import { AppError } from '../../common/errors/app-error';
import type { AuthenticatedUser } from '../auth.types';
import { REQUIRE_VERIFIED_FEMALE_KEY } from '../decorators/auth.decorators';

@Injectable()
export class VerifiedFemaleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRE_VERIFIED_FEMALE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required.', HttpStatus.UNAUTHORIZED);
    }

    if (request.user.gender !== Gender.FEMALE) {
      throw new AppError(
        ErrorCode.COMFORT_FILTER_DENIED,
        'Restricted to verified female students.',
        HttpStatus.FORBIDDEN,
      );
    }

    return true;
  }
}
