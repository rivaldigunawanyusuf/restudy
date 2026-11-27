import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth.types';

export const IS_PUBLIC_KEY = 'restudy:is_public';
export const IS_OPTIONAL_AUTH_KEY = 'restudy:is_optional_auth';
export const ROLES_KEY = 'restudy:roles';
export const REQUIRE_VERIFIED_FEMALE_KEY = 'restudy:require_verified_female';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const RequireVerifiedFemale = () => SetMetadata(REQUIRE_VERIFIED_FEMALE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | null => {
    const request = ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    return request.user ?? null;
  },
);
