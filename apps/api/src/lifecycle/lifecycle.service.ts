import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { MEET_LIFECYCLE_JOBS, MEET_LIFECYCLE_QUEUE, type MeetStatus } from '@restudy/shared';
import { type Job, Queue, Worker } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import Redis from 'ioredis';
import { loadEnv } from '../config/env';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { meetParticipants, studyMeets, users } from '../db/schema';
import { PushService } from '../push/push.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

export interface MeetLifecycleJobData {
  meetId: string;
  jobName: string;
}

const HOST_AUTORELEASE_PENALTY = 15;
const HOST_ABSENT_PENALTY = 10;
const COOLDOWN_HOURS = 24;

@Injectable()
export class LifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LifecycleService.name);
  private queueRedis!: Redis;
  private workerRedis!: Redis;
  private queue!: Queue<MeetLifecycleJobData>;
  private worker!: Worker<MeetLifecycleJobData>;

  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly pushService: PushService,
  ) {}

  onModuleInit(): void {
    const env = loadEnv();
    this.queueRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.workerRedis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

    this.queue = new Queue<MeetLifecycleJobData>(MEET_LIFECYCLE_QUEUE, {
      connection: this.queueRedis,
    });

    this.worker = new Worker<MeetLifecycleJobData>(
      MEET_LIFECYCLE_QUEUE,
      async (job) => this.processJob(job),
      {
        connection: this.workerRedis,
        concurrency: 4,
      },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(
        `Lifecycle job ${job?.id ?? 'unknown'} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
    }
    if (this.queue) {
      await this.queue.close();
    }
    if (this.workerRedis && this.workerRedis.status !== 'end') {
      await this.workerRedis.quit();
    }
    if (this.queueRedis && this.queueRedis.status !== 'end') {
      await this.queueRedis.quit();
    }
  }

  private jobId(jobName: string, meetId: string): string {
    // BullMQ v5 rejects ':' in custom jobId strings, so separate parts with '-'.
    return `${jobName}-${meetId}`;
  }

  async scheduleMeetLifecycle(meetId: string, startTime: Date, endTime: Date): Promise<void> {
    if (!this.queue) return;

    const nowMs = Date.now();
    const jobs: Array<{ name: string; targetMs: number }> = [
      { name: MEET_LIFECYCLE_JOBS.REMIND_15M, targetMs: startTime.getTime() - 15 * 60_000 },
      { name: MEET_LIFECYCLE_JOBS.OPEN_CHECKIN, targetMs: startTime.getTime() - 5 * 60_000 },
      { name: MEET_LIFECYCLE_JOBS.AUTO_RELEASE_CHECK, targetMs: startTime.getTime() + 10 * 60_000 },
      { name: MEET_LIFECYCLE_JOBS.START_QUIZ, targetMs: endTime.getTime() - 10 * 60_000 },
      { name: MEET_LIFECYCLE_JOBS.COMPLETE_MEET, targetMs: endTime.getTime() },
    ];

    await Promise.all(
      jobs
        .filter((j) => j.targetMs > nowMs - 60_000)
        .map((j) =>
          this.queue.add(
            j.name,
            { meetId, jobName: j.name },
            {
              jobId: this.jobId(j.name, meetId),
              delay: Math.max(0, j.targetMs - nowMs),
              removeOnComplete: true,
              removeOnFail: 50,
            },
          ),
        ),
    );
  }

  async cancelMeetLifecycle(meetId: string): Promise<void> {
    if (!this.queue) return;
    const names = Object.values(MEET_LIFECYCLE_JOBS);
    await Promise.all(
      names.map(async (name) => {
        const job = await this.queue.getJob(this.jobId(name, meetId));
        if (job) {
          await job.remove().catch(() => undefined);
        }
      }),
    );
  }

  async enqueueImmediateJob(jobName: string, meetId: string): Promise<Job<MeetLifecycleJobData>> {
    return this.queue.add(
      jobName,
      { meetId, jobName },
      {
        jobId: `${this.jobId(jobName, meetId)}-manual-${Date.now()}`,
        delay: 0,
        removeOnFail: 50,
      },
    );
  }

  async processJob(job: Job<MeetLifecycleJobData>): Promise<void> {
    const meetId = job.data.meetId;
    switch (job.name) {
      case MEET_LIFECYCLE_JOBS.REMIND_15M:
        await this.handleReminder(meetId);
        break;
      case MEET_LIFECYCLE_JOBS.OPEN_CHECKIN:
        await this.handleOpenCheckin(meetId);
        break;
      case MEET_LIFECYCLE_JOBS.AUTO_RELEASE_CHECK:
        await this.handleAutoReleaseCheck(meetId);
        break;
      case MEET_LIFECYCLE_JOBS.START_QUIZ:
        await this.handleStartQuiz(meetId);
        break;
      case MEET_LIFECYCLE_JOBS.COMPLETE_MEET:
        await this.handleCompleteMeet(meetId);
        break;
      default:
        this.logger.warn(`Unknown lifecycle job: ${job.name}`);
    }
  }

  private async handleReminder(meetId: string): Promise<void> {
    const [meet] = await this.db
      .select({ id: studyMeets.id, title: studyMeets.title, status: studyMeets.status })
      .from(studyMeets)
      .where(eq(studyMeets.id, meetId));

    if (!meet || (meet.status !== 'SCHEDULED' && meet.status !== 'CHECKIN_OPEN')) {
      return;
    }

    await this.pushService.notifyMeetConfirmedUsers(meetId, {
      title: 'Check-in opens soon on Restudy',
      body: `${meet.title} starts in 15 minutes. Head to your pod to scan the kiosk QR.`,
      url: `/meets/${meetId}/live`,
      tag: `remind-${meetId}`,
    });
  }

  async handleOpenCheckin(meetId: string): Promise<void> {
    const outcome = await this.db.transaction(async (tx) => {
      const res = await tx.execute(
        sql`SELECT id, pod_id, status FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const row = res.rows[0] as { id: string; pod_id: string; status: MeetStatus } | undefined;
      if (!row || row.status !== 'SCHEDULED') {
        return null;
      }

      await tx
        .update(studyMeets)
        .set({ status: 'CHECKIN_OPEN', updatedAt: new Date() })
        .where(eq(studyMeets.id, meetId));

      return { podId: row.pod_id };
    });

    if (outcome) {
      this.realtimeGateway.broadcastMeetStateChanged(meetId, 'CHECKIN_OPEN');
      await this.realtimeGateway.broadcastPodUpdated(outcome.podId);
    }
  }

  async handleAutoReleaseCheck(meetId: string): Promise<void> {
    const outcome = await this.db.transaction(async (tx) => {
      const res = await tx.execute(
        sql`SELECT id, pod_id, host_id, status FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const row = res.rows[0] as
        | { id: string; pod_id: string; host_id: string; status: MeetStatus }
        | undefined;
      if (!row) {
        return null;
      }
      if (row.status === 'COMPLETED' || row.status === 'AUTO_RELEASED' || row.status === 'CANCELLED') {
        return null;
      }

      const confirmedRows = await tx
        .select({
          id: meetParticipants.id,
          userId: meetParticipants.userId,
          checkedInAt: meetParticipants.checkedInAt,
        })
        .from(meetParticipants)
        .where(
          and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.status, 'CONFIRMED')),
        );

      const checkedInRows = confirmedRows.filter((p) => p.checkedInAt !== null);

      if (checkedInRows.length === 0) {
        await tx
          .update(studyMeets)
          .set({ status: 'AUTO_RELEASED', updatedAt: new Date() })
          .where(eq(studyMeets.id, meetId));

        if (confirmedRows.length > 0) {
          await tx
            .update(meetParticipants)
            .set({ status: 'NO_SHOW' })
            .where(inArray(meetParticipants.id, confirmedRows.map((p) => p.id)));
        }

        await this.applyHostNoShowPenalty(tx, row.host_id, HOST_AUTORELEASE_PENALTY);

        return {
          podId: row.pod_id,
          newStatus: 'AUTO_RELEASED' as MeetStatus,
        };
      }

      const hostCheckedIn = checkedInRows.some((p) => p.userId === row.host_id);
      if (!hostCheckedIn) {
        await this.applyHostNoShowPenalty(tx, row.host_id, HOST_ABSENT_PENALTY);
      }

      if (row.status === 'SCHEDULED' || row.status === 'CHECKIN_OPEN') {
        await tx
          .update(studyMeets)
          .set({ status: 'ACTIVE', updatedAt: new Date() })
          .where(eq(studyMeets.id, meetId));
        return {
          podId: row.pod_id,
          newStatus: 'ACTIVE' as MeetStatus,
        };
      }

      return {
        podId: row.pod_id,
        newStatus: null,
      };
    });

    if (outcome) {
      if (outcome.newStatus) {
        this.realtimeGateway.broadcastMeetStateChanged(meetId, outcome.newStatus);
      }
      await this.realtimeGateway.broadcastPodUpdated(outcome.podId);

      if (outcome.newStatus === 'AUTO_RELEASED') {
        await this.pushService.notifyMeetConfirmedUsers(meetId, {
          title: 'Study meet auto-released',
          body: 'No participants checked in within 15 minutes, so the pod was released.',
          url: `/meets/${meetId}`,
          tag: `autorelease-${meetId}`,
        });
      }
    }
  }

  private async applyHostNoShowPenalty(
    tx: Pick<Database, 'execute' | 'update'>,
    hostId: string,
    points: number,
  ): Promise<void> {
    const userRes = await tx.execute(
      sql`SELECT id, reliability_score, consecutive_no_shows, booking_cooldown_until FROM users WHERE id = ${hostId} FOR UPDATE`,
    );
    const hostRow = userRes.rows[0] as
      | {
          id: string;
          reliability_score: number;
          consecutive_no_shows: number;
          booking_cooldown_until: Date | string | null;
        }
      | undefined;

    if (!hostRow) return;

    const nextScore = Math.max(0, hostRow.reliability_score - points);
    const nextNoShows = hostRow.consecutive_no_shows + 1;
    const shouldCooldown = nextScore < 70 || nextNoShows >= 2;
    const nextCooldown = shouldCooldown
      ? new Date(Date.now() + COOLDOWN_HOURS * 3_600_000)
      : hostRow.booking_cooldown_until
        ? new Date(hostRow.booking_cooldown_until)
        : null;

    await tx
      .update(users)
      .set({
        reliabilityScore: nextScore,
        consecutiveNoShows: nextNoShows,
        bookingCooldownUntil: nextCooldown,
        updatedAt: new Date(),
      })
      .where(eq(users.id, hostId));
  }

  async handleStartQuiz(meetId: string): Promise<void> {
    const outcome = await this.db.transaction(async (tx) => {
      const res = await tx.execute(
        sql`SELECT id, pod_id, status FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const row = res.rows[0] as { id: string; pod_id: string; status: MeetStatus } | undefined;
      if (!row || row.status !== 'ACTIVE') {
        return null;
      }

      await tx
        .update(studyMeets)
        .set({ status: 'QUIZ_ACTIVE', updatedAt: new Date() })
        .where(eq(studyMeets.id, meetId));

      return { podId: row.pod_id };
    });

    if (outcome) {
      this.realtimeGateway.broadcastMeetStateChanged(meetId, 'QUIZ_ACTIVE');
      await this.realtimeGateway.broadcastPodUpdated(outcome.podId);
      await this.pushService.notifyMeetConfirmedUsers(
        meetId,
        {
          title: 'Final 10-Min Quiz is live',
          body: 'Answer peer MCQs and send kudos before the pod wraps up.',
          url: `/meets/${meetId}/quiz`,
          tag: `quiz-${meetId}`,
        },
        true,
      );
    }
  }

  async handleCompleteMeet(meetId: string): Promise<void> {
    const outcome = await this.db.transaction(async (tx) => {
      const res = await tx.execute(
        sql`SELECT id, pod_id, status FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const row = res.rows[0] as { id: string; pod_id: string; status: MeetStatus } | undefined;
      if (!row || (row.status !== 'ACTIVE' && row.status !== 'QUIZ_ACTIVE')) {
        return null;
      }

      await tx
        .update(studyMeets)
        .set({ status: 'COMPLETED', updatedAt: new Date() })
        .where(eq(studyMeets.id, meetId));

      const confirmedRows = await tx
        .select({
          id: meetParticipants.id,
          userId: meetParticipants.userId,
          checkedInAt: meetParticipants.checkedInAt,
        })
        .from(meetParticipants)
        .where(
          and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.status, 'CONFIRMED')),
        );

      const uncheckedIds = confirmedRows.filter((p) => !p.checkedInAt).map((p) => p.id);
      if (uncheckedIds.length > 0) {
        await tx
          .update(meetParticipants)
          .set({ status: 'NO_SHOW' })
          .where(inArray(meetParticipants.id, uncheckedIds));
      }

      const checkedInUserIds = confirmedRows.filter((p) => p.checkedInAt).map((p) => p.userId);
      if (checkedInUserIds.length > 0) {
        await tx
          .update(users)
          .set({ consecutiveNoShows: 0, updatedAt: new Date() })
          .where(inArray(users.id, checkedInUserIds));
      }

      return { podId: row.pod_id };
    });

    if (outcome) {
      this.realtimeGateway.broadcastMeetStateChanged(meetId, 'COMPLETED');
      await this.realtimeGateway.broadcastPodUpdated(outcome.podId);
    }
  }
}
