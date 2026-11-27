import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type CourseWithTopics,
  ErrorCode,
  type MeetCardSummary,
  type MeetDetailSummary,
  type PodLiveResponse,
  type PodScheduleResponse,
  type PresignPdfUploadResponse,
} from '@restudy/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv, resetEnvCache } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { userCourses, users } from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';
import { StorageService } from '../src/storage/storage.service';

const env = loadEnv();

describe('Phase 2 Integration: Auth, Courses, Pods, Privacy & MinIO Storage', () => {
  let app: INestApplication;
  let conn: DatabaseConnection;
  let storageService: StorageService;

  beforeAll(async () => {
    process.env.DATABASE_URL = env.TEST_DATABASE_URL;
    resetEnvCache();
    await runMigrations(env.TEST_DATABASE_URL);
    conn = createDatabaseConnection(env.TEST_DATABASE_URL);
    await seedDatabase(conn.db);

    const [hana] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, 'hana.kartika@std.itb.ac.id'));
    if (hana) {
      await conn.db.delete(userCourses).where(eq(userCourses.userId, hana.id));
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    storageService = app.get(StorageService);
  });

  afterAll(async () => {
    await app.close();
    await conn.pool.end();
  });

  it('supports demo accounts, login, refresh rotation, logout, and onboarding course updates', async () => {
    const server = app.getHttpServer();

    const demoRes = await request(server).get('/api/v1/auth/demo-accounts').expect(200);
    expect(demoRes.body).toHaveLength(6);

    const hanaDemo = demoRes.body.find(
      (acc: { email: string }) => acc.email === 'hana.kartika@std.itb.ac.id',
    );
    expect(hanaDemo.hasEnrolledCourses).toBe(false);

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'hana.kartika@std.itb.ac.id', password: 'Password123!' })
      .expect(200);

    expect(loginRes.body.accessToken).toBeTruthy();
    expect(loginRes.body.user.needsOnboarding).toBe(true);
    const setCookie = loginRes.headers['set-cookie'];
    expect(Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie)).toContain(
      'restudy_refresh=',
    );

    const agent = request.agent(server);
    await agent
      .post('/api/v1/auth/login')
      .send({ email: 'hana.kartika@std.itb.ac.id', password: 'Password123!' })
      .expect(200);

    const refreshRes = await agent.post('/api/v1/auth/refresh').expect(200);
    const accessToken = refreshRes.body.accessToken as string;
    expect(accessToken).toBeTruthy();

    const coursesRes = await request(server).get('/api/v1/courses').expect(200);
    const courses = coursesRes.body as CourseWithTopics[];
    expect(courses).toHaveLength(5);

    await request(server)
      .put('/api/v1/users/me/courses')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ courseIds: [courses[0]!.id, courses[1]!.id] })
      .expect(200);

    const meRes = await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(meRes.body.needsOnboarding).toBe(false);
    expect(meRes.body.enrolledCourseIds).toHaveLength(2);

    const statsRes = await request(server)
      .get('/api/v1/users/me/stats')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(statsRes.body.enrolledCoursesCount).toBe(2);

    await agent.post('/api/v1/auth/logout').expect(200);
    await agent.post('/api/v1/auth/refresh').expect(401);
  });

  it('serves live 8-pod map and 30-min WIB schedule without leaking secrets', async () => {
    const server = app.getHttpServer();

    const liveRes = await request(server).get('/api/v1/pods/live').expect(200);
    const live = liveRes.body as PodLiveResponse;
    expect(live.pods).toHaveLength(8);
    expect(live.building.name).toContain('Labtek V');

    for (const pod of live.pods) {
      expect(pod).not.toHaveProperty('qrSecret');
      expect(pod).not.toHaveProperty('kioskToken');
    }

    const schedRes = await request(server)
      .get(`/api/v1/pods/${live.pods[0]!.id}/schedule?date=2026-12-01`)
      .expect(200);
    const schedule = schedRes.body as PodScheduleResponse;
    expect(schedule.slots).toHaveLength(18);
    expect(schedule.slots[0]?.startWib).toBe('09:00');
    expect(schedule.slots[17]?.endWib).toBe('18:00');
  });

  it('enforces GIRLS_ONLY server-side eligibility and strips sensitive user attributes in lobbies', async () => {
    const server = app.getHttpServer();

    const [femaleLogin, maleLogin] = await Promise.all([
      request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'nawal.alhamid@std.itb.ac.id', password: 'Password123!' })
        .expect(200),
      request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'rivaldi.yusuf@std.itb.ac.id', password: 'Password123!' })
        .expect(200),
    ]);

    const femaleToken = femaleLogin.body.accessToken as string;
    const maleToken = maleLogin.body.accessToken as string;

    const [femaleMeetsRes, maleMeetsRes] = await Promise.all([
      request(server).get('/api/v1/meets').set('Authorization', `Bearer ${femaleToken}`).expect(200),
      request(server).get('/api/v1/meets').set('Authorization', `Bearer ${maleToken}`).expect(200),
    ]);

    const femaleMeets = femaleMeetsRes.body as MeetCardSummary[];
    const maleMeets = maleMeetsRes.body as MeetCardSummary[];
    const girlsOnlyFemale = femaleMeets.find((m) => m.comfortTags.includes('GIRLS_ONLY'));
    const girlsOnlyMale = maleMeets.find((m) => m.comfortTags.includes('GIRLS_ONLY'));

    expect(girlsOnlyFemale).toBeDefined();
    expect(girlsOnlyMale).toBeDefined();
    expect(girlsOnlyFemale!.host).not.toHaveProperty('gender');
    expect(girlsOnlyFemale!.host).not.toHaveProperty('email');
    expect(girlsOnlyFemale!.host).not.toHaveProperty('nim');
    expect(girlsOnlyMale!.eligibility.canJoin).toBe(false);
    expect(girlsOnlyMale!.eligibility.reason).toContain('verified female');

    const detailRes = await request(server)
      .get(`/api/v1/meets/${girlsOnlyFemale!.id}`)
      .set('Authorization', `Bearer ${maleToken}`)
      .expect(200);
    const detail = detailRes.body as MeetDetailSummary;
    expect(detail.eligibility.canJoin).toBe(false);
    expect(detail.checklist.length).toBeGreaterThan(0);
  });

  it('presigns PDF upload to MinIO and rejects non-PDF magic bytes on verification', async () => {
    const server = app.getHttpServer();

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'nawal.alhamid@std.itb.ac.id', password: 'Password123!' })
      .expect(200);
    const token = loginRes.body.accessToken as string;

    const presignValid = await request(server)
      .post('/api/v1/storage/presign-pdf')
      .set('Authorization', `Bearer ${token}`)
      .send({
        filename: 'IF2110 Lecture Notes.pdf',
        contentType: 'application/pdf',
        sizeBytes: 256,
      })
      .expect(201);

    const payload = presignValid.body as PresignPdfUploadResponse;
    expect(payload.uploadUrl).toContain('restudy-materials');

    const pdfBytes = Buffer.from('%PDF-1.7\n%Restudy test PDF\n', 'utf8');
    const putValid = await fetch(payload.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdfBytes,
    });
    expect(putValid.ok).toBe(true);

    const verified = await storageService.verifyUploadedPdfObject(payload.fileKey);
    expect(verified.sizeBytes).toBe(pdfBytes.length);

    const presignBad = await request(server)
      .post('/api/v1/storage/presign-pdf')
      .set('Authorization', `Bearer ${token}`)
      .send({
        filename: 'fake.pdf',
        contentType: 'application/pdf',
        sizeBytes: 128,
      })
      .expect(201);

    const fakeBytes = Buffer.from('NOT_A_PDF_SCRIPT', 'utf8');
    await fetch((presignBad.body as PresignPdfUploadResponse).uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: fakeBytes,
    });

    await expect(
      storageService.verifyUploadedPdfObject((presignBad.body as PresignPdfUploadResponse).fileKey),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });
  });
});
