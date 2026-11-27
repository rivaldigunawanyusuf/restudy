import type { Gender, UserRole } from '@restudy/shared';

export interface AuthenticatedUser {
  id: string;
  email: string;
  nim: string;
  fullName: string;
  role: UserRole;
  gender: Gender;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  nim: string;
  fullName: string;
  role: UserRole;
  gender: Gender;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  type: 'refresh';
}

export const REFRESH_COOKIE_NAME = 'restudy_refresh';
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
export const ACCESS_TTL_SECONDS = 15 * 60;
