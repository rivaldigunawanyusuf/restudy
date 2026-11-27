import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ErrorCode,
  KudosBadge,
  MEET_LIFECYCLE_JOBS,
  type PastMeetArchiveItem,
  type PushStatusResponse,
  type QuizAttemptSummary,
  type QuizSessionResponse,
} from '@restudy/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv, resetEnvCache } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import {
  courses,
  meetMcqs,
  meetParticipants,
  pods,
  studyMeets,
  users,
} from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';
import { LifecycleService } from '../src/lifecycle/lifecycle.service';

const env = loadEnv();

async function waitForCondition(check: () => Promise<boolean>, timeoutMs = 4000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  return false;
}

describe('Phase 5 Quiz, Push & Kudos Integration', () => {
  let app: INestApplication;
  let dbConn: DatabaseConnection;
  let lifecycleService: LifecycleService;
  const createdMeetIds: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = env.TEST_DATABASE_URL;
    resetEnvCache();
    await runMigrations(env.TEST_DATABASE_URL);
    dbConn = createDatabaseConnection(env.TEST_DATABASE_URL);
    await seedDatabase(dbConn.db);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    lifecycleService = app.get(LifecycleService);
  });

  afterAll(async () => {
    for (const id of createdMeetIds) {
      await dbConn.db.delete(studyMeets).where(eq(studyMeets.id, id)).catch(() => undefined);
    }
    await app?.close();
    await dbConn?.pool.end();
  });

  async function loginAs(email: string): Promise<{ token: string; userId: string }> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);
    return {
      token: (res.body as { accessToken: string }).accessToken,
      userId: (res.body as { user: { id: string } }).user.id,
    };
  }

  it('handles VAPID public key, push subscribe/status/unsubscribe', async () => {
    const budi = await loginAs('rivaldi.yusuf@std.itb.ac.id');

    const keyRes = await request(app.getHttpServer())
      .get('/api/v1/push/vapid-public-key')
      .expect(200);
    expect((keyRes.body as { publicKey: string }).publicKey.length).toBeGreaterThan(20);

    const endpoint = `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`;
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/push/subscribe')
      .set('Authorization', `Bearer ${budi.token}`)
      .send({
        endpoint,
        keys: { p256dh: 'BTestKey12345', auth: 'AuthSecret123' },
      })
      .expect(201);
    expect((subRes.body as PushStatusResponse).enabled).toBe(true);
    expect((subRes.body as PushStatusResponse).subscriptionCount).toBeGreaterThanOrEqual(1);

    const delRes = await request(app.getHttpServer())
      .delete('/api/v1/push/subscribe')
      .set('Authorization', `Bearer ${budi.token}`)
      .send({ endpoint })
      .expect(200);
    expect((delRes.body as PushStatusResponse).enabled).toBe(false);
  });

  it('enforces anti-self-answer MCQ gate, quiz trigger, kudos, and archive hydration', async () => {
    const budi = await loginAs('rivaldi.yusuf@std.itb.ac.id');
    const nadia = await loginAs('nadia.putri@std.itb.ac.id');

    const [course] = await dbConn.db
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.code, 'IF2110'));
    const [pod] = await dbConn.db.select({ id: pods.id }).from(pods).where(eq(pods.code, 'POD-08'));
    const [budiRow] = await dbConn.db.select({ id: users.id }).from(users).where(eq(users.id, budi.userId));
    expect(course && pod && budiRow).toBeTruthy();

    const startTime = new Date(Date.now() - 40 * 60_000);
    const endTime = new Date(Date.now() + 8 * 60_000);

    const [meet] = await dbConn.db
      .insert(studyMeets)
      .values({
        podId: pod!.id,
        courseId: course!.id,
        hostId: budi.userId,
        title: 'Phase 5 Final Quiz Integration Meet',
        goalNote: 'Quiz gate test',
        startTime,
        endTime,
        seatLimit: 4,
        comfortTags: ['SILENT_FOCUS'],
        vibePreset: 'EXAM_DRILL',
        status: 'ACTIVE',
      })
      .returning();
    createdMeetIds.push(meet!.id);

    await dbConn.db.insert(meetParticipants).values([
      {
        meetId: meet!.id,
        userId: budi.userId,
        status: 'CONFIRMED',
        checkedInAt: new Date(Date.now() - 35 * 60_000),
      },
      {
        meetId: meet!.id,
        userId: nadia.userId,
        status: 'CONFIRMED',
        checkedInAt: new Date(Date.now() - 32 * 60_000),
      },
    ]);

    const [budiMcq, nadiaMcq] = await dbConn.db
      .insert(meetMcqs)
      .values([
        {
          meetId: meet!.id,
          authorId: budi.userId,
          questionText: 'Budi authored question on AVL balance?',
          optionA: '1',
          optionB: '2',
          optionC: '3',
          optionD: '4',
          correctOption: 'A',
          explanation: 'Max balance factor magnitude is 1.',
        },
        {
          meetId: meet!.id,
          authorId: nadia.userId,
          questionText: 'Nadia authored question on Dijkstra queue?',
          optionA: 'Stack',
          optionB: 'Min-Heap',
          optionC: 'Deque',
          optionD: 'Trie',
          correctOption: 'B',
          explanation: 'Dijkstra extracts the minimum tentative distance.',
        },
      ])
      .returning();

    const nonHostTrigger = await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/quiz/trigger`)
      .set('Authorization', `Bearer ${nadia.token}`)
      .expect(403);
    expect((nonHostTrigger.body as { error: { code: string } }).error.code).toBe(ErrorCode.FORBIDDEN);

    const hostTrigger = await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/quiz/trigger`)
      .set('Authorization', `Bearer ${budi.token}`)
      .expect(201);
    expect((hostTrigger.body as { status: string }).status).toBe('QUIZ_ACTIVE');

    const budiSessionRes = await request(app.getHttpServer())
      .get(`/api/v1/meets/${meet!.id}/quiz`)
      .set('Authorization', `Bearer ${budi.token}`)
      .expect(200);
    const budiSession = budiSessionRes.body as QuizSessionResponse;
    expect(budiSession.excludedSelfAuthoredCount).toBe(1);
    expect(budiSession.eligibleCount).toBe(1);
    expect(budiSession.questions[0]?.mcqId).toBe(nadiaMcq!.id);
    expect((budiSession.questions[0] as unknown as Record<string, unknown>).correctOption).toBeUndefined();

    // Anti-self-answer rejection
    const selfAttempt = await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/quiz/submit`)
      .set('Authorization', `Bearer ${budi.token}`)
      .send({
        answers: [{ mcqId: budiMcq!.id, selectedOption: 'A' }],
      })
      .expect(403);
    expect((selfAttempt.body as { error: { code: string } }).error.code).toBe(ErrorCode.FORBIDDEN);

    // Valid Budi submission
    const budiSubmit = await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/quiz/submit`)
      .set('Authorization', `Bearer ${budi.token}`)
      .send({
        answers: [{ mcqId: nadiaMcq!.id, selectedOption: 'B' }],
      })
      .expect(201);
    const attemptSummary = budiSubmit.body as QuizAttemptSummary;
    expect(attemptSummary.correctCount).toBe(1);
    expect(attemptSummary.scorePercent).toBe(100);
    expect(attemptSummary.answers[0]?.explanation).toContain('minimum tentative distance');

    // Duplicate submission blocked
    await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/quiz/submit`)
      .set('Authorization', `Bearer ${budi.token}`)
      .send({
        answers: [{ mcqId: nadiaMcq!.id, selectedOption: 'B' }],
      })
      .expect(409);

    // Nadia sends kudos to Budi
    const kudosRes = await request(app.getHttpServer())
      .post(`/api/v1/meets/${meet!.id}/kudos`)
      .set('Authorization', `Bearer ${nadia.token}`)
      .send({
        toUserId: budi.userId,
        badge: KudosBadge.CLEAR_EXPLAINER,
      })
      .expect(201);
    expect((kudosRes.body as { badge: string }).badge).toBe(KudosBadge.CLEAR_EXPLAINER);

    // Complete meet via BullMQ and inspect Budi's archive
    await lifecycleService.enqueueImmediateJob(MEET_LIFECYCLE_JOBS.COMPLETE_MEET, meet!.id);
    const completed = await waitForCondition(async () => {
      const [row] = await dbConn.db
        .select({ status: studyMeets.status })
        .from(studyMeets)
        .where(eq(studyMeets.id, meet!.id));
      return row?.status === 'COMPLETED';
    });
    expect(completed).toBe(true);

    const archiveRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/archive')
      .set('Authorization', `Bearer ${budi.token}`)
      .expect(200);
    const archive = archiveRes.body as PastMeetArchiveItem[];
    const entry = archive.find((item) => item.meetId === meet!.id);
    expect(entry).toBeTruthy();
    expect(entry?.attempt?.scorePercent).toBe(100);
    expect(entry?.receivedKudos).toEqual([{ badge: KudosBadge.CLEAR_EXPLAINER, count: 1 }]);
  });
});
