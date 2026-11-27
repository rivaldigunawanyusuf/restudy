import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type AdminAnalyticsResponse,
  type AdminPodBlockItem,
  ErrorCode,
} from '@restudy/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv, resetEnvCache } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { courses, pods } from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';

const env = loadEnv();

describe('Phase 6 Admin Console, RBAC & Telemetry Integration', () => {
  let app: INestApplication;
  let dbConn: DatabaseConnection;
  let createdCourseId: string | null = null;
  let maintenancePodId: string | null = null;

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
  });

  afterAll(async () => {
    if (createdCourseId) {
      await dbConn.db.delete(courses).where(eq(courses.id, createdCourseId)).catch(() => undefined);
    }
    if (maintenancePodId) {
      await dbConn.db
        .update(pods)
        .set({ isMaintenance: false })
        .where(eq(pods.id, maintenancePodId))
        .catch(() => undefined);
    }
    await app?.close();
    await dbConn?.pool.end();
  });

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);
    return (res.body as { accessToken: string }).accessToken;
  }

  it('denies non-staff roles from /admin/* and records student telemetry events', async () => {
    const studentToken = await loginAs('rivaldi.yusuf@std.itb.ac.id');

    const denied = await request(app.getHttpServer())
      .get('/api/v1/admin/analytics')
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe(ErrorCode.FORBIDDEN);

    const telemetryRes = await request(app.getHttpServer())
      .post('/api/v1/telemetry/events')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        eventType: 'host_wizard_completed',
        durationMs: 27500,
        metadata: { source: 'phase6-test' },
      })
      .expect(201);
    expect((telemetryRes.body as { eventType: string }).eventType).toBe('host_wizard_completed');
  });

  it('allows campus staff to toggle pod maintenance, manage blocks & courses, inspect analytics, and export PII-free CSV', async () => {
    const staffToken = await loginAs('staff.labtek@itb.ac.id');

    const [podRow] = await dbConn.db.select({ id: pods.id }).from(pods).where(eq(pods.code, 'POD-07'));
    expect(podRow).toBeTruthy();
    maintenancePodId = podRow!.id;

    // 1. Toggle pod maintenance on & off
    const maintOn = await request(app.getHttpServer())
      .patch(`/api/v1/admin/pods/${podRow!.id}/maintenance`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ isMaintenance: true })
      .expect(200);
    expect((maintOn.body as { isMaintenance: boolean }).isMaintenance).toBe(true);

    const maintOff = await request(app.getHttpServer())
      .patch(`/api/v1/admin/pods/${podRow!.id}/maintenance`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ isMaintenance: false })
      .expect(200);
    expect((maintOff.body as { isMaintenance: boolean }).isMaintenance).toBe(false);

    // 2. Create & delete administrative pod block
    const blockStart = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const blockEnd = new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString();

    const blockCreate = await request(app.getHttpServer())
      .post(`/api/v1/admin/pods/${podRow!.id}/blocks`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        reason: 'Projector & Acoustic Calibration',
        startTime: blockStart,
        endTime: blockEnd,
      })
      .expect(201);
    const createdBlock = blockCreate.body as AdminPodBlockItem;
    expect(createdBlock.podCode).toBe('POD-07');

    const listBlocksRes = await request(app.getHttpServer())
      .get('/api/v1/admin/pods/blocks')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect((listBlocksRes.body as AdminPodBlockItem[]).some((b) => b.id === createdBlock.id)).toBe(true);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/blocks/${createdBlock.id}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    // 3. Create new course & add syllabus topic
    const courseRes = await request(app.getHttpServer())
      .post('/api/v1/admin/courses')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        code: 'IF3110',
        name: 'Pengembangan Aplikasi Berbasis Web',
        department: 'STEI',
        tagline: 'Full-stack PWA architecture and web security clinics.',
        accentColor: '#0F766E',
      })
      .expect(201);
    createdCourseId = (courseRes.body as { id: string }).id;

    const topicRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/courses/${createdCourseId}/syllabus`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        weekNumber: 1,
        title: 'REST APIs, WebSockets & Offline Service Workers',
      })
      .expect(201);
    expect((topicRes.body as { weekNumber: number }).weekNumber).toBe(1);

    // 4. Analytics summary (backed by enriched seed)
    const analyticsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/analytics?days=30')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    const analytics = analyticsRes.body as AdminAnalyticsResponse;
    expect(analytics.totals.completedMeets).toBeGreaterThanOrEqual(1);
    expect(analytics.totals.quizAttemptCount).toBeGreaterThanOrEqual(2);
    expect(analytics.podUtilization).toHaveLength(8);

    // 5. Anonymized CSV export (strict PII guard)
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/admin/export/csv')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('meet_id,anonymized_host_hash,course_code,pod_code');
    expect(csvRes.text).toContain('IF2110');
    expect(csvRes.text).not.toContain('@std.itb.ac.id');
    expect(csvRes.text).not.toContain('@itb.ac.id');
    expect(csvRes.text).not.toContain('13523');
  });
});
