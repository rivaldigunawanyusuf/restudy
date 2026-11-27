import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACTIVE_MEET_STATUSES,
  type AdminAnalyticsResponse,
  type AdminPodBlockItem,
  type CreateCourseDto,
  type CreateSyllabusTopicDto,
  ErrorCode,
  type PodBlockDto,
  type TogglePodMaintenanceDto,
} from '@restudy/shared';
import { and, desc, eq, gt, gte, inArray, lt } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  buildings,
  courses,
  meetKudos,
  meetParticipants,
  podBlocks,
  pods,
  quizAttempts,
  studyMeets,
  syllabusTopics,
  telemetryEvents,
} from '../db/schema';
import { RealtimeGateway } from '../realtime/realtime.gateway';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function anonymizeId(rawId: string): string {
  return createHash('sha256').update(rawId).digest('hex').slice(0, 12);
}

@Injectable()
export class AdminService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async togglePodMaintenance(podId: string, dto: TogglePodMaintenanceDto) {
    const [updated] = await this.db
      .update(pods)
      .set({ isMaintenance: dto.isMaintenance })
      .where(eq(pods.id, podId))
      .returning();

    if (!updated) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Pod not found.', HttpStatus.NOT_FOUND);
    }

    await this.realtimeGateway.broadcastPodUpdated(podId);
    return {
      podId: updated.id,
      code: updated.code,
      isMaintenance: updated.isMaintenance,
    };
  }

  async listPodBlocks(): Promise<AdminPodBlockItem[]> {
    const rows = await this.db
      .select({
        id: podBlocks.id,
        podId: podBlocks.podId,
        podCode: pods.code,
        podName: pods.name,
        reason: podBlocks.reason,
        startTime: podBlocks.startTime,
        endTime: podBlocks.endTime,
        createdAt: podBlocks.createdAt,
      })
      .from(podBlocks)
      .innerJoin(pods, eq(podBlocks.podId, pods.id))
      .orderBy(desc(podBlocks.startTime));

    return rows.map((row) => ({
      id: row.id,
      podId: row.podId,
      podCode: row.podCode,
      podName: row.podName,
      reason: row.reason,
      startTime: row.startTime.toISOString(),
      endTime: row.endTime.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async createPodBlock(podId: string, adminUserId: string, dto: PodBlockDto): Promise<AdminPodBlockItem> {
    const [pod] = await this.db
      .select({ id: pods.id, code: pods.code, name: pods.name })
      .from(pods)
      .where(eq(pods.id, podId));

    if (!pod) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Pod not found.', HttpStatus.NOT_FOUND);
    }

    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);

    const conflictingMeets = await this.db
      .select({ id: studyMeets.id, title: studyMeets.title })
      .from(studyMeets)
      .where(
        and(
          eq(studyMeets.podId, podId),
          inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
          lt(studyMeets.startTime, endTime),
          gt(studyMeets.endTime, startTime),
        ),
      );

    if (conflictingMeets.length > 0) {
      throw new AppError(
        ErrorCode.POD_CONFLICT,
        `Cannot block pod ${pod.code} because it overlaps active study meet "${conflictingMeets[0]!.title}".`,
        HttpStatus.CONFLICT,
      );
    }

    const [created] = await this.db
      .insert(podBlocks)
      .values({
        podId,
        createdBy: adminUserId,
        reason: dto.reason,
        startTime,
        endTime,
      })
      .returning();

    await this.realtimeGateway.broadcastPodUpdated(podId);

    return {
      id: created!.id,
      podId: pod.id,
      podCode: pod.code,
      podName: pod.name,
      reason: created!.reason,
      startTime: created!.startTime.toISOString(),
      endTime: created!.endTime.toISOString(),
      createdAt: created!.createdAt.toISOString(),
    };
  }

  async deletePodBlock(blockId: string) {
    const [deleted] = await this.db
      .delete(podBlocks)
      .where(eq(podBlocks.id, blockId))
      .returning();

    if (!deleted) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Pod block not found.', HttpStatus.NOT_FOUND);
    }

    await this.realtimeGateway.broadcastPodUpdated(deleted.podId);
    return { deletedId: deleted.id, podId: deleted.podId };
  }

  async createCourse(dto: CreateCourseDto) {
    const [existing] = await this.db
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.code, dto.code));

    if (existing) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Course ${dto.code} already exists.`,
        HttpStatus.CONFLICT,
      );
    }

    const [created] = await this.db
      .insert(courses)
      .values({
        code: dto.code,
        name: dto.name,
        faculty: dto.department,
        clubName: `${dto.code} ${dto.name} Club`,
        clubBio: dto.tagline ?? `Collaborative campus study club for ${dto.name}.`,
        accentHex: dto.accentColor ?? '#1D4ED8',
        isActive: true,
      })
      .returning();

    if (dto.syllabusTopics && dto.syllabusTopics.length > 0) {
      await this.db.insert(syllabusTopics).values(
        dto.syllabusTopics.map((topic, idx) => ({
          courseId: created!.id,
          weekNumber: topic.weekNumber,
          title: topic.title,
          sortOrder: idx + 1,
        })),
      );
    }

    return created!;
  }

  async addSyllabusTopic(courseId: string, dto: CreateSyllabusTopicDto) {
    const [course] = await this.db
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.id, courseId));

    if (!course) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Course not found.', HttpStatus.NOT_FOUND);
    }

    const [created] = await this.db
      .insert(syllabusTopics)
      .values({
        courseId,
        weekNumber: dto.weekNumber,
        title: dto.title,
        sortOrder: dto.weekNumber,
      })
      .returning();

    return created!;
  }

  async getAnalytics(windowDays = 30): Promise<AdminAnalyticsResponse> {
    const since = new Date(Date.now() - windowDays * 86_400_000);

    const [meetsRows, courseRows, podRows, blockRows, telemetryRows] = await Promise.all([
      this.db
        .select({
          id: studyMeets.id,
          courseId: studyMeets.courseId,
          podId: studyMeets.podId,
          status: studyMeets.status,
          startTime: studyMeets.startTime,
        })
        .from(studyMeets)
        .where(gte(studyMeets.startTime, since)),
      this.db
        .select({ id: courses.id, code: courses.code, name: courses.name })
        .from(courses)
        .where(eq(courses.isActive, true)),
      this.db
        .select({
          id: pods.id,
          code: pods.code,
          name: pods.name,
          isMaintenance: pods.isMaintenance,
          buildingName: buildings.name,
        })
        .from(pods)
        .innerJoin(buildings, eq(pods.buildingId, buildings.id)),
      this.db
        .select({ id: podBlocks.id, podId: podBlocks.podId, endTime: podBlocks.endTime })
        .from(podBlocks)
        .where(gte(podBlocks.endTime, new Date())),
      this.db
        .select({
          eventType: telemetryEvents.eventType,
          durationMs: telemetryEvents.durationMs,
        })
        .from(telemetryEvents)
        .where(gte(telemetryEvents.createdAt, since)),
    ]);

    const meetIds = meetsRows.map((m) => m.id);
    const participantRows =
      meetIds.length > 0
        ? await this.db
            .select({
              meetId: meetParticipants.meetId,
              status: meetParticipants.status,
              checkedInAt: meetParticipants.checkedInAt,
            })
            .from(meetParticipants)
            .where(inArray(meetParticipants.meetId, meetIds))
        : [];

    const quizRows =
      meetIds.length > 0
        ? await this.db
            .select({
              meetId: quizAttempts.meetId,
              scorePercent: quizAttempts.scorePercent,
            })
            .from(quizAttempts)
            .where(inArray(quizAttempts.meetId, meetIds))
        : [];

    const kudosRows =
      meetIds.length > 0
        ? await this.db
            .select({ meetId: meetKudos.meetId })
            .from(meetKudos)
            .where(inArray(meetKudos.meetId, meetIds))
        : [];

    const totalMeets = meetsRows.length;
    const completedMeets = meetsRows.filter((m) => m.status === 'COMPLETED').length;
    const autoReleasedMeets = meetsRows.filter((m) => m.status === 'AUTO_RELEASED').length;
    const cancelledMeets = meetsRows.filter((m) => m.status === 'CANCELLED').length;
    const activeOrScheduledMeets = meetsRows.filter((m) =>
      ACTIVE_MEET_STATUSES.includes(m.status as (typeof ACTIVE_MEET_STATUSES)[number]),
    ).length;

    const checkedInSeats = participantRows.filter((p) => p.checkedInAt !== null).length;
    const noShowSeats = participantRows.filter((p) => p.status === 'NO_SHOW').length;
    const totalConfirmedSeats = participantRows.filter(
      (p) => p.status === 'CONFIRMED' || p.status === 'NO_SHOW',
    ).length;

    const avgQuizScorePercent =
      quizRows.length > 0
        ? Math.round(
            (quizRows.reduce((sum, q) => sum + Number(q.scorePercent), 0) / quizRows.length) * 100,
          ) / 100
        : null;

    const checkInRatePercent =
      totalConfirmedSeats > 0 ? Math.round((checkedInSeats / totalConfirmedSeats) * 1000) / 10 : 0;
    const autoReleaseRatePercent =
      totalMeets > 0 ? Math.round((autoReleasedMeets / totalMeets) * 1000) / 10 : 0;
    const quizCompletionRatePercent =
      checkedInSeats > 0 ? Math.round((quizRows.length / checkedInSeats) * 1000) / 10 : 0;

    const checkedInByMeet = new Map<string, number>();
    for (const p of participantRows) {
      if (p.checkedInAt) {
        checkedInByMeet.set(p.meetId, (checkedInByMeet.get(p.meetId) ?? 0) + 1);
      }
    }

    const topCourses = courseRows
      .map((course) => {
        const courseMeets = meetsRows.filter((m) => m.courseId === course.id);
        const courseCheckedIn = courseMeets.reduce(
          (sum, m) => sum + (checkedInByMeet.get(m.id) ?? 0),
          0,
        );
        return {
          courseId: course.id,
          code: course.code,
          name: course.name,
          meetCount: courseMeets.length,
          checkedInSeats: courseCheckedIn,
        };
      })
      .sort((a, b) => b.meetCount - a.meetCount || a.code.localeCompare(b.code));

    const podUtilization = podRows
      .map((pod) => ({
        podId: pod.id,
        code: pod.code,
        name: pod.name,
        buildingName: pod.buildingName,
        isMaintenance: pod.isMaintenance,
        meetCount: meetsRows.filter((m) => m.podId === pod.id).length,
        activeBlocksCount: blockRows.filter((b) => b.podId === pod.id).length,
      }))
      .sort((a, b) => a.code.localeCompare(b.code));

    const telemetryBuckets = new Map<
      string,
      { count: number; durationSum: number; durationCount: number }
    >();
    for (const ev of telemetryRows) {
      const bucket = telemetryBuckets.get(ev.eventType) ?? {
        count: 0,
        durationSum: 0,
        durationCount: 0,
      };
      bucket.count += 1;
      if (typeof ev.durationMs === 'number') {
        bucket.durationSum += ev.durationMs;
        bucket.durationCount += 1;
      }
      telemetryBuckets.set(ev.eventType, bucket);
    }

    const telemetryBreakdown = Array.from(telemetryBuckets.entries())
      .map(([eventType, bucket]) => ({
        eventType,
        count: bucket.count,
        avgDurationMs:
          bucket.durationCount > 0 ? Math.round(bucket.durationSum / bucket.durationCount) : null,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      windowDays,
      totals: {
        totalMeets,
        completedMeets,
        autoReleasedMeets,
        cancelledMeets,
        activeOrScheduledMeets,
        totalConfirmedSeats,
        checkedInSeats,
        noShowSeats,
        quizAttemptCount: quizRows.length,
        avgQuizScorePercent,
        totalKudosCount: kudosRows.length,
        telemetryEventCount: telemetryRows.length,
      },
      rates: {
        checkInRatePercent,
        autoReleaseRatePercent,
        quizCompletionRatePercent,
      },
      topCourses,
      podUtilization,
      telemetryBreakdown,
    };
  }

  async exportAnonymizedCsv(): Promise<string> {
    const meetRows = await this.db
      .select({
        meetId: studyMeets.id,
        hostId: studyMeets.hostId,
        courseCode: courses.code,
        podCode: pods.code,
        status: studyMeets.status,
        vibePreset: studyMeets.vibePreset,
        seatLimit: studyMeets.seatLimit,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .innerJoin(pods, eq(studyMeets.podId, pods.id))
      .orderBy(desc(studyMeets.startTime));

    const participants = await this.db
      .select({
        meetId: meetParticipants.meetId,
        status: meetParticipants.status,
        checkedInAt: meetParticipants.checkedInAt,
      })
      .from(meetParticipants);

    const quizRows = await this.db
      .select({
        meetId: quizAttempts.meetId,
        scorePercent: quizAttempts.scorePercent,
      })
      .from(quizAttempts);

    const kudosRows = await this.db
      .select({ meetId: meetKudos.meetId })
      .from(meetKudos);

    const headers = [
      'meet_id',
      'anonymized_host_hash',
      'course_code',
      'pod_code',
      'status',
      'vibe_preset',
      'seat_limit',
      'confirmed_seats',
      'checked_in_seats',
      'no_show_seats',
      'quiz_attempts',
      'avg_quiz_score_percent',
      'kudos_count',
      'start_time_utc',
      'end_time_utc',
    ];

    const lines = [headers.join(',')];
    for (const meet of meetRows) {
      const mParts = participants.filter((p) => p.meetId === meet.meetId);
      const confirmedSeats = mParts.filter(
        (p) => p.status === 'CONFIRMED' || p.status === 'NO_SHOW',
      ).length;
      const checkedInSeats = mParts.filter((p) => p.checkedInAt !== null).length;
      const noShowSeats = mParts.filter((p) => p.status === 'NO_SHOW').length;
      const mQuizzes = quizRows.filter((q) => q.meetId === meet.meetId);
      const avgQuiz =
        mQuizzes.length > 0
          ? (
              mQuizzes.reduce((sum, q) => sum + Number(q.scorePercent), 0) / mQuizzes.length
            ).toFixed(2)
          : '';
      const kudosCount = kudosRows.filter((k) => k.meetId === meet.meetId).length;

      lines.push(
        [
          meet.meetId,
          anonymizeId(meet.hostId),
          meet.courseCode,
          meet.podCode,
          meet.status,
          meet.vibePreset,
          meet.seatLimit,
          confirmedSeats,
          checkedInSeats,
          noShowSeats,
          mQuizzes.length,
          avgQuiz,
          kudosCount,
          meet.startTime.toISOString(),
          meet.endTime.toISOString(),
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    return lines.join('\n');
  }
}
