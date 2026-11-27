import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  type AuthSessionResponse,
  type DemoAccountSummary,
  ErrorCode,
  type Gender,
  type LoginDto,
  type SafeUserProfile,
  type UserRole,
} from '@restudy/shared';
import bcrypt from 'bcryptjs';
import { eq, inArray } from 'drizzle-orm';
import type Redis from 'ioredis';
import { AppError } from '../common/errors/app-error';
import { loadEnv } from '../config/env';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { userCourses, users } from '../db/schema';
import { REDIS_CLIENT } from '../redis/redis.module';
import {
  ACCESS_TTL_SECONDS,
  type AccessTokenPayload,
  REFRESH_TTL_SECONDS,
  type RefreshTokenPayload,
} from './auth.types';

const DEMO_PERSONAS: Array<{ email: string; personaLabel: string }> = [
  { email: 'hana.kartika@std.itb.ac.id', personaLabel: 'First-Time Member (Onboarding)' },
  { email: 'nawal.alhamid@std.itb.ac.id', personaLabel: 'Study Member (Girls Only Eligible)' },
  { email: 'alya.rahma@std.itb.ac.id', personaLabel: 'Club Captain (IF2110 & IF2120)' },
  { email: 'rivaldi.yusuf@std.itb.ac.id', personaLabel: 'Study Member (Male)' },
  { email: 'mentor.laras@itb.ac.id', personaLabel: 'Peer Mentor (Coach)' },
  { email: 'staff.labtek@itb.ac.id', personaLabel: 'Campus Venue Admin' },
];

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly jwtService: JwtService,
  ) {}

  private refreshKey(userId: string, jti: string): string {
    return `refresh:${userId}:${jti}`;
  }

  private async ensureRedisReady(): Promise<void> {
    if (this.redis.status === 'wait') {
      await this.redis.connect();
    }
  }

  async getDemoAccounts(): Promise<DemoAccountSummary[]> {
    const env = loadEnv();
    if (!env.ENABLE_DEMO_ACCOUNTS) {
      return [];
    }

    const emails = DEMO_PERSONAS.map((item) => item.email);
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        nim: users.nim,
        role: users.role,
      })
      .from(users)
      .where(inArray(users.email, emails));

    const userIds = rows.map((row) => row.id);
    const courseRows =
      userIds.length > 0
        ? await this.db
            .select({ userId: userCourses.userId })
            .from(userCourses)
            .where(inArray(userCourses.userId, userIds))
        : [];
    const enrolledUserSet = new Set(courseRows.map((row) => row.userId));
    const rowByEmail = new Map(rows.map((row) => [row.email, row]));

    return DEMO_PERSONAS.flatMap((persona) => {
      const row = rowByEmail.get(persona.email);
      if (!row) {
        return [];
      }
      return [
        {
          email: row.email,
          fullName: row.fullName,
          nim: row.nim,
          role: row.role as UserRole,
          personaLabel: persona.personaLabel,
          hasEnrolledCourses: enrolledUserSet.has(row.id),
        },
      ];
    });
  }

  async buildSafeProfile(userId: string): Promise<SafeUserProfile> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) {
      throw new AppError(ErrorCode.NOT_FOUND, 'User account not found.', HttpStatus.NOT_FOUND);
    }

    const enrolled = await this.db
      .select({ courseId: userCourses.courseId })
      .from(userCourses)
      .where(eq(userCourses.userId, user.id));

    const enrolledCourseIds = enrolled.map((row) => row.courseId);
    const role = user.role as UserRole;

    return {
      id: user.id,
      email: user.email,
      nim: user.nim,
      fullName: user.fullName,
      role,
      gender: user.gender as Gender,
      reliabilityScore: user.reliabilityScore,
      consecutiveNoShows: user.consecutiveNoShows,
      bookingCooldownUntil: user.bookingCooldownUntil ? user.bookingCooldownUntil.toISOString() : null,
      enrolledCourseIds,
      needsOnboarding: role !== 'CAMPUS_STAFF' && enrolledCourseIds.length === 0,
    };
  }

  private async issueTokens(profile: SafeUserProfile): Promise<{
    session: AuthSessionResponse;
    refreshToken: string;
  }> {
    const env = loadEnv();
    const jti = randomUUID();

    const accessPayload: AccessTokenPayload = {
      sub: profile.id,
      email: profile.email,
      nim: profile.nim,
      fullName: profile.fullName,
      role: profile.role,
      gender: profile.gender,
      type: 'access',
    };

    const refreshPayload: RefreshTokenPayload = {
      sub: profile.id,
      jti,
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: env.JWT_SECRET,
        expiresIn: ACCESS_TTL_SECONDS,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: env.JWT_REFRESH_SECRET,
        expiresIn: REFRESH_TTL_SECONDS,
      }),
    ]);

    await this.ensureRedisReady();
    await this.redis.set(this.refreshKey(profile.id, jti), '1', 'EX', REFRESH_TTL_SECONDS);

    return {
      session: {
        accessToken,
        user: profile,
      },
      refreshToken,
    };
  }

  async login(dto: LoginDto): Promise<{ session: AuthSessionResponse; refreshToken: string }> {
    const email = dto.email.toLowerCase();
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    if (!user) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Invalid campus email or password.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Invalid campus email or password.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const profile = await this.buildSafeProfile(user.id);
    return this.issueTokens(profile);
  }

  async refresh(refreshToken: string | undefined): Promise<{
    session: AuthSessionResponse;
    refreshToken: string;
  }> {
    if (!refreshToken) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Missing refresh token.', HttpStatus.UNAUTHORIZED);
    }

    const env = loadEnv();
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: env.JWT_REFRESH_SECRET,
      });
      if (payload.type !== 'refresh' || !payload.jti || !payload.sub) {
        throw new Error('Malformed refresh token.');
      }
    } catch {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Refresh session is invalid or expired.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    await this.ensureRedisReady();
    const key = this.refreshKey(payload.sub, payload.jti);
    const deleted = await this.redis.del(key);
    if (deleted !== 1) {
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Refresh token has already been used or revoked.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const profile = await this.buildSafeProfile(payload.sub);
    return this.issueTokens(profile);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) {
      return;
    }

    try {
      const env = loadEnv();
      const payload = await this.jwtService.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: env.JWT_REFRESH_SECRET,
      });
      if (payload.type === 'refresh' && payload.jti && payload.sub) {
        await this.ensureRedisReady();
        await this.redis.del(this.refreshKey(payload.sub, payload.jti));
      }
    } catch {
      // Ignore expired/invalid refresh cookie during logout cleanup.
    }
  }
}
