import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACTIVE_MEET_STATUSES,
  type ClubMemberRole,
  ErrorCode,
  type KudosBadge,
  type UpdateUserCoursesDto,
  type UserStatsResponse,
} from '@restudy/shared';
import { and, count, eq, inArray } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  courses,
  meetKudos,
  meetParticipants,
  studyMeets,
  userCourses,
  users,
} from '../db/schema';

@Injectable()
export class UsersService {
  constructor(@Inject(DB_CLIENT) private readonly db: Database) {}

  async updateEnrolledCourses(userId: string, dto: UpdateUserCoursesDto) {
    const uniqueCourseIds = Array.from(new Set(dto.courseIds));
    const activeCourses = await this.db
      .select({ id: courses.id })
      .from(courses)
      .where(and(inArray(courses.id, uniqueCourseIds), eq(courses.isActive, true)));

    if (activeCourses.length !== uniqueCourseIds.length) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'One or more selected courses do not exist or are inactive.',
        HttpStatus.NOT_FOUND,
      );
    }

    const [userRow] = await this.db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId));

    const defaultClubRole: ClubMemberRole =
      userRow?.role === 'CLUB_LEADER'
        ? 'CAPTAIN'
        : userRow?.role === 'PEER_MENTOR'
          ? 'MENTOR'
          : 'MEMBER';

    await this.db.transaction(async (tx) => {
      const existing = await tx
        .select({ courseId: userCourses.courseId, clubRole: userCourses.clubRole })
        .from(userCourses)
        .where(eq(userCourses.userId, userId));

      const existingRoleMap = new Map(existing.map((row) => [row.courseId, row.clubRole]));

      await tx.delete(userCourses).where(eq(userCourses.userId, userId));
      await tx.insert(userCourses).values(
        uniqueCourseIds.map((courseId) => ({
          userId,
          courseId,
          clubRole: existingRoleMap.get(courseId) ?? defaultClubRole,
        })),
      );
    });

    return {
      enrolledCourseIds: uniqueCourseIds,
      needsOnboarding: false,
    };
  }

  async getStats(userId: string): Promise<UserStatsResponse> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!user) {
      throw new AppError(ErrorCode.NOT_FOUND, 'User not found.', HttpStatus.NOT_FOUND);
    }

    const [enrolledRows, upcomingCountRows, completedCountRows, kudosRows] = await Promise.all([
      this.db
        .select({ clubRole: userCourses.clubRole })
        .from(userCourses)
        .where(eq(userCourses.userId, userId)),
      this.db
        .select({ value: count() })
        .from(meetParticipants)
        .innerJoin(studyMeets, eq(meetParticipants.meetId, studyMeets.id))
        .where(
          and(
            eq(meetParticipants.userId, userId),
            inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
            inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
          ),
        ),
      this.db
        .select({ value: count() })
        .from(meetParticipants)
        .innerJoin(studyMeets, eq(meetParticipants.meetId, studyMeets.id))
        .where(
          and(
            eq(meetParticipants.userId, userId),
            eq(meetParticipants.status, 'CONFIRMED'),
            eq(studyMeets.status, 'COMPLETED'),
          ),
        ),
      this.db
        .select({ badge: meetKudos.badge })
        .from(meetKudos)
        .where(eq(meetKudos.toUserId, userId)),
    ]);

    const kudosCounts = {
      CLEAR_EXPLAINER: 0,
      GREAT_MCQ: 0,
      ON_TIME_HERO: 0,
      total: 0,
    };
    for (const row of kudosRows) {
      const badge = row.badge as KudosBadge;
      kudosCounts[badge] += 1;
      kudosCounts.total += 1;
    }

    const ledClubsCount = enrolledRows.filter(
      (row) => row.clubRole === 'CAPTAIN' || row.clubRole === 'MENTOR',
    ).length;

    return {
      reliabilityScore: user.reliabilityScore,
      consecutiveNoShows: user.consecutiveNoShows,
      bookingCooldownUntil: user.bookingCooldownUntil ? user.bookingCooldownUntil.toISOString() : null,
      enrolledCoursesCount: enrolledRows.length,
      upcomingMeetsCount: upcomingCountRows[0]?.value ?? 0,
      completedMeetsCount: completedCountRows[0]?.value ?? 0,
      ledClubsCount,
      kudosCounts,
    };
  }
}
