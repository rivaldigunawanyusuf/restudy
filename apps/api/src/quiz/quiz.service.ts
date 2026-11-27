import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type ClubMemberRole,
  ErrorCode,
  type KudosBadge,
  type McqOption,
  type MeetStatus,
  type PastMeetArchiveItem,
  type QuizAttemptAnswerDetail,
  type QuizAttemptSummary,
  type QuizKudosRecipient,
  type QuizSessionResponse,
  type StudyVibePreset,
  type SubmitKudosDto,
  type SubmitKudosResponse,
  type SubmitQuizDto,
} from '@restudy/shared';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  buildings,
  courses,
  meetKudos,
  meetMcqs,
  meetParticipants,
  pods,
  quizAnswers,
  quizAttempts,
  studyMeets,
  syllabusTopics,
  telemetryEvents,
  userCourses,
  users,
} from '../db/schema';
import { PushService } from '../push/push.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  filterAndOrderQuizMcqs,
  gradeQuizSubmission,
  type StoredMcqRecord,
} from './quiz.calculator';

const EARLY_QUIZ_WINDOW_MS = 15 * 60_000;

function toPublicDisplayName(fullName: string): string {
  return fullName.replace(/\s*\(.*?\)\s*/g, ' ').trim() || fullName;
}

function toPublicHandle(fullName: string): string {
  const clean = toPublicDisplayName(fullName);
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return clean;
  }
  return `${parts[0]} ${parts[parts.length - 1]![0]}.`;
}

@Injectable()
export class QuizService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly pushService: PushService,
  ) {}

  async triggerEarlyQuiz(meetId: string, actor: AuthenticatedUser): Promise<{ meetId: string; status: MeetStatus }> {
    const outcome = await this.db.transaction(async (tx) => {
      const res = await tx.execute(
        sql`SELECT id, pod_id, host_id, status, end_time FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const row = res.rows[0] as
        | { id: string; pod_id: string; host_id: string; status: MeetStatus; end_time: Date | string }
        | undefined;

      if (!row) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
      }
      if (row.host_id !== actor.id) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Only the session host can start the final quiz early.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (row.status === 'QUIZ_ACTIVE') {
        return { podId: row.pod_id, alreadyActive: true };
      }
      if (row.status !== 'ACTIVE') {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `Early quiz can only be triggered while the session is ACTIVE (current: ${row.status}).`,
          HttpStatus.CONFLICT,
        );
      }

      const endMs = new Date(row.end_time).getTime();
      if (endMs - Date.now() > EARLY_QUIZ_WINDOW_MS) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'Early quiz trigger is only available during the final 15 minutes of the session.',
          HttpStatus.CONFLICT,
        );
      }

      await tx
        .update(studyMeets)
        .set({ status: 'QUIZ_ACTIVE', updatedAt: new Date() })
        .where(eq(studyMeets.id, meetId));

      return { podId: row.pod_id, alreadyActive: false };
    });

    if (!outcome.alreadyActive) {
      this.realtimeGateway.broadcastMeetStateChanged(meetId, 'QUIZ_ACTIVE');
      await this.realtimeGateway.broadcastPodUpdated(outcome.podId);
      await this.pushService.notifyMeetConfirmedUsers(
        meetId,
        {
          title: 'Final 10-Min Quiz started',
          body: 'Your host opened the wrap-up quiz. Submit peer MCQs and send kudos.',
          url: `/meets/${meetId}/quiz`,
          tag: `quiz-${meetId}`,
        },
        true,
      );
    }

    return {
      meetId,
      status: 'QUIZ_ACTIVE',
    };
  }

  private async loadMeetMcqRecords(meetId: string): Promise<StoredMcqRecord[]> {
    const rows = await this.db
      .select({
        id: meetMcqs.id,
        authorId: meetMcqs.authorId,
        authorFullName: users.fullName,
        syllabusTopicTitle: syllabusTopics.title,
        questionText: meetMcqs.questionText,
        optionA: meetMcqs.optionA,
        optionB: meetMcqs.optionB,
        optionC: meetMcqs.optionC,
        optionD: meetMcqs.optionD,
        correctOption: meetMcqs.correctOption,
        explanation: meetMcqs.explanation,
      })
      .from(meetMcqs)
      .innerJoin(users, eq(meetMcqs.authorId, users.id))
      .leftJoin(syllabusTopics, eq(meetMcqs.syllabusTopicId, syllabusTopics.id))
      .where(eq(meetMcqs.meetId, meetId));

    return rows.map((row) => ({
      id: row.id,
      authorId: row.authorId,
      authorPublicHandle: toPublicHandle(row.authorFullName),
      syllabusTopicTitle: row.syllabusTopicTitle ?? null,
      questionText: row.questionText,
      optionA: row.optionA,
      optionB: row.optionB,
      optionC: row.optionC,
      optionD: row.optionD,
      correctOption: row.correctOption as McqOption,
      explanation: row.explanation ?? null,
    }));
  }

  private async loadAttemptSummary(attemptId: string, attemptRow: {
    totalQuestions: number;
    correctCount: number;
    scorePercent: string;
    startedAt: Date;
    submittedAt: Date | null;
  }): Promise<QuizAttemptSummary> {
    const answerRows = await this.db
      .select({
        mcqId: quizAnswers.mcqId,
        selectedOption: quizAnswers.selectedOption,
        isCorrect: quizAnswers.isCorrect,
        questionText: meetMcqs.questionText,
        optionA: meetMcqs.optionA,
        optionB: meetMcqs.optionB,
        optionC: meetMcqs.optionC,
        optionD: meetMcqs.optionD,
        correctOption: meetMcqs.correctOption,
        explanation: meetMcqs.explanation,
      })
      .from(quizAnswers)
      .innerJoin(meetMcqs, eq(quizAnswers.mcqId, meetMcqs.id))
      .where(eq(quizAnswers.attemptId, attemptId));

    const answers: QuizAttemptAnswerDetail[] = answerRows.map((row) => ({
      mcqId: row.mcqId,
      questionText: row.questionText,
      options: {
        A: row.optionA,
        B: row.optionB,
        C: row.optionC,
        D: row.optionD,
      },
      selectedOption: row.selectedOption as McqOption,
      correctOption: row.correctOption as McqOption,
      isCorrect: row.isCorrect,
      explanation: row.explanation ?? null,
    }));

    return {
      attemptId,
      totalQuestions: attemptRow.totalQuestions,
      correctCount: attemptRow.correctCount,
      scorePercent: Number(attemptRow.scorePercent),
      startedAt: attemptRow.startedAt.toISOString(),
      submittedAt: (attemptRow.submittedAt ?? attemptRow.startedAt).toISOString(),
      answers,
    };
  }

  async getQuizSession(meetId: string, actor: AuthenticatedUser): Promise<QuizSessionResponse> {
    const [meet] = await this.db
      .select({
        id: studyMeets.id,
        title: studyMeets.title,
        courseId: studyMeets.courseId,
        courseCode: courses.code,
        hostId: studyMeets.hostId,
        status: studyMeets.status,
        endTime: studyMeets.endTime,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .where(eq(studyMeets.id, meetId));

    if (!meet) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }

    const participantRows = await this.db
      .select({
        userId: meetParticipants.userId,
        status: meetParticipants.status,
        checkedInAt: meetParticipants.checkedInAt,
        fullName: users.fullName,
      })
      .from(meetParticipants)
      .innerJoin(users, eq(meetParticipants.userId, users.id))
      .where(eq(meetParticipants.meetId, meetId));

    const myParticipant = participantRows.find(
      (row) => row.userId === actor.id && row.status === 'CONFIRMED',
    );
    const isParticipantCheckedIn = Boolean(myParticipant?.checkedInAt);

    const allMcqs = await this.loadMeetMcqRecords(meetId);
    const { eligible, excludedSelfAuthoredCount } = filterAndOrderQuizMcqs(
      allMcqs,
      actor.id,
      meetId,
    );

    const [attemptRow] = await this.db
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.meetId, meetId), eq(quizAttempts.userId, actor.id)));

    const attempt = attemptRow ? await this.loadAttemptSummary(attemptRow.id, attemptRow) : null;

    const checkedInPeerIds = participantRows
      .filter((row) => row.status === 'CONFIRMED' && row.checkedInAt && row.userId !== actor.id)
      .map((row) => row.userId);

    const clubRoles =
      checkedInPeerIds.length > 0
        ? await this.db
            .select({ userId: userCourses.userId, clubRole: userCourses.clubRole })
            .from(userCourses)
            .where(
              and(eq(userCourses.courseId, meet.courseId), inArray(userCourses.userId, checkedInPeerIds)),
            )
        : [];
    const roleMap = new Map(clubRoles.map((r) => [r.userId, r.clubRole]));

    const givenKudosRows = await this.db
      .select({
        toUserId: meetKudos.toUserId,
        badge: meetKudos.badge,
      })
      .from(meetKudos)
      .where(and(eq(meetKudos.meetId, meetId), eq(meetKudos.fromUserId, actor.id)));
    const givenKudosMap = new Map(givenKudosRows.map((k) => [k.toUserId, k.badge as KudosBadge]));

    const kudosRecipients: QuizKudosRecipient[] = participantRows
      .filter((row) => row.status === 'CONFIRMED' && row.checkedInAt && row.userId !== actor.id)
      .map((row) => ({
        userId: row.userId,
        publicHandle: toPublicHandle(row.fullName),
        displayName: toPublicDisplayName(row.fullName),
        roleBadge:
          row.userId === meet.hostId
            ? 'HOST'
            : ((roleMap.get(row.userId) ?? 'MEMBER') as ClubMemberRole),
        alreadyGivenBadge: givenKudosMap.get(row.userId) ?? null,
      }));

    const canStartEarly =
      meet.hostId === actor.id &&
      meet.status === 'ACTIVE' &&
      meet.endTime.getTime() - Date.now() <= EARLY_QUIZ_WINDOW_MS;

    return {
      meetId: meet.id,
      meetTitle: meet.title,
      courseCode: meet.courseCode,
      meetStatus: meet.status,
      canStartEarly,
      isParticipantCheckedIn,
      eligibleCount: eligible.length,
      totalPoolCount: allMcqs.length,
      excludedSelfAuthoredCount,
      questions: eligible.map((mcq) => ({
        mcqId: mcq.id,
        questionText: mcq.questionText,
        options: {
          A: mcq.optionA,
          B: mcq.optionB,
          C: mcq.optionC,
          D: mcq.optionD,
        },
        authorPublicHandle: mcq.authorPublicHandle,
        syllabusTopicTitle: mcq.syllabusTopicTitle,
      })),
      attempt,
      kudosRecipients,
    };
  }

  async submitQuiz(meetId: string, dto: SubmitQuizDto, actor: AuthenticatedUser): Promise<QuizAttemptSummary> {
    const allMcqs = await this.loadMeetMcqRecords(meetId);
    const { eligible } = filterAndOrderQuizMcqs(allMcqs, actor.id, meetId);

    const summary = await this.db.transaction(async (tx) => {
      const meetRes = await tx.execute(
        sql`SELECT id, status FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const meetRow = meetRes.rows[0] as { id: string; status: MeetStatus } | undefined;
      if (!meetRow) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
      }

      if (meetRow.status !== 'QUIZ_ACTIVE') {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `Quiz submission is only open during QUIZ_ACTIVE (current: ${meetRow.status}).`,
          HttpStatus.CONFLICT,
        );
      }

      const [participant] = await tx
        .select({
          status: meetParticipants.status,
          checkedInAt: meetParticipants.checkedInAt,
        })
        .from(meetParticipants)
        .where(and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.userId, actor.id)));

      if (!participant || participant.status !== 'CONFIRMED' || !participant.checkedInAt) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'You must be a checked-in participant of this meet to submit the quiz.',
          HttpStatus.FORBIDDEN,
        );
      }

      const [existing] = await tx
        .select({ id: quizAttempts.id })
        .from(quizAttempts)
        .where(and(eq(quizAttempts.meetId, meetId), eq(quizAttempts.userId, actor.id)));

      if (existing) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'You have already submitted this quiz attempt.',
          HttpStatus.CONFLICT,
        );
      }

      if (eligible.length === 0) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'No peer-authored MCQs are eligible to answer in this meet.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const graded = gradeQuizSubmission(eligible, dto.answers);
      if (!graded.ok) {
        if (graded.reason === 'SELF_OR_INELIGIBLE') {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            'Submitted answers include a self-authored or invalid MCQ for this meet.',
            HttpStatus.FORBIDDEN,
          );
        }
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          graded.reason === 'DUPLICATE_MCQ'
            ? 'Duplicate answers submitted for the same MCQ.'
            : 'Please answer every eligible peer question before submitting.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const now = new Date();
      const [insertedAttempt] = await tx
        .insert(quizAttempts)
        .values({
          meetId,
          userId: actor.id,
          totalQuestions: graded.result.totalQuestions,
          correctCount: graded.result.correctCount,
          scorePercent: graded.result.scorePercent.toFixed(2),
          startedAt: now,
          submittedAt: now,
        })
        .returning();

      await tx.insert(quizAnswers).values(
        graded.result.details.map((detail) => ({
          attemptId: insertedAttempt!.id,
          mcqId: detail.mcqId,
          selectedOption: detail.selectedOption,
          isCorrect: detail.isCorrect,
        })),
      );

      await tx.insert(telemetryEvents).values({
        userId: actor.id,
        meetId,
        eventType: 'quiz_submitted',
        durationMs: null,
        metadata: {
          totalQuestions: graded.result.totalQuestions,
          correctCount: graded.result.correctCount,
          scorePercent: graded.result.scorePercent,
        },
      });

      return {
        attemptId: insertedAttempt!.id,
        totalQuestions: graded.result.totalQuestions,
        correctCount: graded.result.correctCount,
        scorePercent: graded.result.scorePercent,
        startedAt: insertedAttempt!.startedAt.toISOString(),
        submittedAt: (insertedAttempt!.submittedAt ?? insertedAttempt!.startedAt).toISOString(),
        answers: graded.result.details,
      };
    });

    return summary;
  }

  async submitKudos(
    meetId: string,
    dto: SubmitKudosDto,
    actor: AuthenticatedUser,
  ): Promise<SubmitKudosResponse> {
    if (dto.toUserId === actor.id) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'You cannot send peer kudos to yourself.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [meet] = await this.db
      .select({ id: studyMeets.id, status: studyMeets.status })
      .from(studyMeets)
      .where(eq(studyMeets.id, meetId));

    if (!meet) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }
    if (meet.status !== 'QUIZ_ACTIVE' && meet.status !== 'COMPLETED') {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'Peer kudos unlock once the session reaches QUIZ_ACTIVE or COMPLETED.',
        HttpStatus.CONFLICT,
      );
    }

    const participantRowsFull = await this.db
      .select({ userId: meetParticipants.userId, checkedInAt: meetParticipants.checkedInAt })
      .from(meetParticipants)
      .where(
        and(
          eq(meetParticipants.meetId, meetId),
          eq(meetParticipants.status, 'CONFIRMED'),
          inArray(meetParticipants.userId, [actor.id, dto.toUserId]),
        ),
      );

    const actorCheckedIn = participantRowsFull.some((r) => r.userId === actor.id && r.checkedInAt);
    const targetCheckedIn = participantRowsFull.some(
      (r) => r.userId === dto.toUserId && r.checkedInAt,
    );

    if (!actorCheckedIn || !targetCheckedIn || participantRowsFull.length < 2) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Both you and the recipient must be checked-in participants of this meet.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [saved] = await this.db
      .insert(meetKudos)
      .values({
        meetId,
        fromUserId: actor.id,
        toUserId: dto.toUserId,
        badge: dto.badge,
      })
      .onConflictDoUpdate({
        target: [meetKudos.meetId, meetKudos.fromUserId, meetKudos.toUserId],
        set: {
          badge: dto.badge,
        },
      })
      .returning();

    return {
      kudosId: saved!.id,
      meetId: saved!.meetId,
      toUserId: saved!.toUserId,
      badge: saved!.badge as KudosBadge,
      createdAt: saved!.createdAt.toISOString(),
    };
  }

  async getMyArchive(actorId: string): Promise<PastMeetArchiveItem[]> {
    const participantMeetIdsRows = await this.db
      .select({
        meetId: meetParticipants.meetId,
        checkedInAt: meetParticipants.checkedInAt,
      })
      .from(meetParticipants)
      .where(eq(meetParticipants.userId, actorId));

    const participantMap = new Map(participantMeetIdsRows.map((r) => [r.meetId, Boolean(r.checkedInAt)]));
    const joinedIds = participantMeetIdsRows.map((r) => r.meetId);

    const meetRows = await this.db
      .select({
        id: studyMeets.id,
        title: studyMeets.title,
        hostId: studyMeets.hostId,
        courseCode: courses.code,
        courseName: courses.name,
        podCode: pods.code,
        podName: pods.name,
        buildingName: buildings.name,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
        status: studyMeets.status,
        vibePreset: studyMeets.vibePreset,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .innerJoin(pods, eq(studyMeets.podId, pods.id))
      .innerJoin(buildings, eq(pods.buildingId, buildings.id))
      .where(
        and(
          inArray(studyMeets.status, ['COMPLETED', 'AUTO_RELEASED', 'CANCELLED', 'QUIZ_ACTIVE']),
          joinedIds.length > 0
            ? or(eq(studyMeets.hostId, actorId), inArray(studyMeets.id, joinedIds))
            : eq(studyMeets.hostId, actorId),
        ),
      )
      .orderBy(desc(studyMeets.startTime));

    if (meetRows.length === 0) {
      return [];
    }

    const meetIds = meetRows.map((m) => m.id);
    const attemptRows = await this.db
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.userId, actorId), inArray(quizAttempts.meetId, meetIds)));

    const attemptMap = new Map<string, QuizAttemptSummary>();
    for (const attemptRow of attemptRows) {
      attemptMap.set(attemptRow.meetId, await this.loadAttemptSummary(attemptRow.id, attemptRow));
    }

    const kudosRows = await this.db
      .select({
        meetId: meetKudos.meetId,
        badge: meetKudos.badge,
      })
      .from(meetKudos)
      .where(and(eq(meetKudos.toUserId, actorId), inArray(meetKudos.meetId, meetIds)));

    const kudosByMeet = new Map<string, Map<KudosBadge, number>>();
    for (const row of kudosRows) {
      let badgeMap = kudosByMeet.get(row.meetId);
      if (!badgeMap) {
        badgeMap = new Map<KudosBadge, number>();
        kudosByMeet.set(row.meetId, badgeMap);
      }
      const badge = row.badge as KudosBadge;
      badgeMap.set(badge, (badgeMap.get(badge) ?? 0) + 1);
    }

    return meetRows
      .filter((meet) => meet.status !== 'QUIZ_ACTIVE' || attemptMap.has(meet.id))
      .map((meet) => {
        const badgeMap = kudosByMeet.get(meet.id);
        return {
          meetId: meet.id,
          title: meet.title,
          courseCode: meet.courseCode,
          courseName: meet.courseName,
          podCode: meet.podCode,
          podName: meet.podName,
          buildingName: meet.buildingName,
          startTime: meet.startTime.toISOString(),
          endTime: meet.endTime.toISOString(),
          status: meet.status,
          vibePreset: meet.vibePreset as StudyVibePreset,
          wasHost: meet.hostId === actorId,
          checkedIn: participantMap.get(meet.id) ?? false,
          attempt: attemptMap.get(meet.id) ?? null,
          receivedKudos: badgeMap
            ? Array.from(badgeMap.entries()).map(([badge, countValue]) => ({
                badge,
                count: countValue,
              }))
            : [],
        };
      });
  }
}
