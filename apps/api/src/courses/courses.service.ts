import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACTIVE_MEET_STATUSES,
  type ClubMemberRole,
  type CourseWithTopics,
  ErrorCode,
  type PublicClubLeaderSummary,
  type SyllabusTopicItem,
} from '@restudy/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { courses, studyMeets, syllabusTopics, userCourses, users } from '../db/schema';

function computeInitials(fullName: string): string {
  const parts = fullName
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RS';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function toPublicDisplayName(fullName: string): string {
  return fullName.replace(/\s*\(.*?\)\s*/g, ' ').trim() || fullName;
}

@Injectable()
export class CoursesService {
  constructor(@Inject(DB_CLIENT) private readonly db: Database) {}

  private async enrichCourses(
    courseRows: Array<typeof courses.$inferSelect>,
    viewer: AuthenticatedUser | null,
  ): Promise<CourseWithTopics[]> {
    if (courseRows.length === 0) {
      return [];
    }

    const courseIds = courseRows.map((c) => c.id);

    const [topicRows, membershipRows, activeMeetRows] = await Promise.all([
      this.db
        .select()
        .from(syllabusTopics)
        .where(inArray(syllabusTopics.courseId, courseIds))
        .orderBy(asc(syllabusTopics.sortOrder)),
      this.db
        .select({
          courseId: userCourses.courseId,
          userId: userCourses.userId,
          clubRole: userCourses.clubRole,
          fullName: users.fullName,
        })
        .from(userCourses)
        .innerJoin(users, eq(userCourses.userId, users.id))
        .where(inArray(userCourses.courseId, courseIds)),
      this.db
        .select({
          courseId: studyMeets.courseId,
        })
        .from(studyMeets)
        .where(
          and(
            inArray(studyMeets.courseId, courseIds),
            inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
          ),
        ),
    ]);

    const topicsByCourse = new Map<string, SyllabusTopicItem[]>();
    for (const topic of topicRows) {
      const list = topicsByCourse.get(topic.courseId) ?? [];
      list.push({
        id: topic.id,
        courseId: topic.courseId,
        weekNumber: topic.weekNumber,
        title: topic.title,
        sortOrder: topic.sortOrder,
      });
      topicsByCourse.set(topic.courseId, list);
    }

    const memberCountByCourse = new Map<string, number>();
    const viewerRoleByCourse = new Map<string, ClubMemberRole>();
    const leadersByCourse = new Map<string, PublicClubLeaderSummary[]>();

    for (const m of membershipRows) {
      memberCountByCourse.set(m.courseId, (memberCountByCourse.get(m.courseId) ?? 0) + 1);
      const role = m.clubRole as ClubMemberRole;
      if (viewer && m.userId === viewer.id) {
        viewerRoleByCourse.set(m.courseId, role);
      }
      if (role === 'CAPTAIN' || role === 'MENTOR') {
        const list = leadersByCourse.get(m.courseId) ?? [];
        const displayName = toPublicDisplayName(m.fullName);
        list.push({
          id: m.userId,
          displayName,
          initials: computeInitials(displayName),
          clubRole: role,
        });
        leadersByCourse.set(m.courseId, list);
      }
    }

    const meetCountByCourse = new Map<string, number>();
    for (const meet of activeMeetRows) {
      meetCountByCourse.set(meet.courseId, (meetCountByCourse.get(meet.courseId) ?? 0) + 1);
    }

    return courseRows.map((course) => ({
      id: course.id,
      code: course.code,
      name: course.name,
      faculty: course.faculty,
      clubName: course.clubName || `${course.code} Study Club`,
      clubBio: course.clubBio,
      accentHex: course.accentHex,
      isActive: course.isActive,
      memberCount: memberCountByCourse.get(course.id) ?? 0,
      activeMeetCount: meetCountByCourse.get(course.id) ?? 0,
      viewerClubRole: viewerRoleByCourse.get(course.id) ?? null,
      leaders: (leadersByCourse.get(course.id) ?? []).slice(0, 4),
      topics: topicsByCourse.get(course.id) ?? [],
    }));
  }

  async listActiveCourses(viewer: AuthenticatedUser | null = null): Promise<CourseWithTopics[]> {
    const courseRows = await this.db
      .select()
      .from(courses)
      .where(eq(courses.isActive, true))
      .orderBy(asc(courses.code));

    return this.enrichCourses(courseRows, viewer);
  }

  async getCourseSyllabus(
    courseId: string,
    viewer: AuthenticatedUser | null = null,
  ): Promise<CourseWithTopics> {
    const [course] = await this.db.select().from(courses).where(eq(courses.id, courseId));
    if (!course) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Course not found.', HttpStatus.NOT_FOUND);
    }

    const [enriched] = await this.enrichCourses([course], viewer);
    return enriched!;
  }
}
