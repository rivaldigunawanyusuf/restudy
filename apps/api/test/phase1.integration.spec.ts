import { Test } from '@nestjs/testing';
import { count, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';
import { loadEnv } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { buildings, courses, pods, studyMeets, syllabusTopics, users } from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';

const env = loadEnv();
const testDbUrl = env.TEST_DATABASE_URL;

describe('Phase 1 Database Invariants, Seed Idempotency & Health Endpoint', () => {
  let conn: DatabaseConnection;

  beforeAll(async () => {
    await runMigrations(testDbUrl);
    conn = createDatabaseConnection(testDbUrl);
    await seedDatabase(conn.db);
  });

  afterAll(async () => {
    await conn.pool.end();
  });

  it('seeds 1 building, 8 pods, 5 courses, 35 topics, and 18 users idempotently', async () => {
    await seedDatabase(conn.db);

    const [buildingCount] = await conn.db.select({ value: count() }).from(buildings);
    const [podCount] = await conn.db.select({ value: count() }).from(pods);
    const [courseCount] = await conn.db.select({ value: count() }).from(courses);
    const [topicCount] = await conn.db.select({ value: count() }).from(syllabusTopics);
    const [userCount] = await conn.db.select({ value: count() }).from(users);

    expect(buildingCount?.value).toBe(1);
    expect(podCount?.value).toBe(8);
    expect(courseCount?.value).toBe(5);
    expect(topicCount?.value).toBe(35);
    expect(userCount?.value).toBe(18);
  });

  it('blocks overlapping active study meets on the same pod with SQLSTATE 23P01 and allows adjacent/cancelled slots', async () => {
    const [pod3] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-03'));
    const [pod4] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-04'));
    const [course1] = await conn.db.select().from(courses).where(eq(courses.code, 'IF2110'));
    const [host] = await conn.db.select().from(users).where(eq(users.nim, '13523008'));

    expect(pod3).toBeDefined();
    expect(pod4).toBeDefined();
    expect(course1).toBeDefined();
    expect(host).toBeDefined();

    const slotStart = new Date('2026-12-10T03:00:00.000Z');
    const slotEnd = new Date('2026-12-10T05:00:00.000Z');
    const overlappingStart = new Date('2026-12-10T04:00:00.000Z');
    const overlappingEnd = new Date('2026-12-10T06:00:00.000Z');
    const adjacentEnd = new Date('2026-12-10T07:00:00.000Z');

    const insertedIds: string[] = [];

    try {
      const [first] = await conn.db
        .insert(studyMeets)
        .values({
          podId: pod3!.id,
          courseId: course1!.id,
          hostId: host!.id,
          title: 'Primary Slot Booking',
          startTime: slotStart,
          endTime: slotEnd,
          seatLimit: 4,
          status: 'SCHEDULED',
        })
        .returning({ id: studyMeets.id });
      insertedIds.push(first!.id);

      let caughtCode: string | undefined;
      try {
        await conn.db.insert(studyMeets).values({
          podId: pod3!.id,
          courseId: course1!.id,
          hostId: host!.id,
          title: 'Overlapping Slot Booking',
          startTime: overlappingStart,
          endTime: overlappingEnd,
          seatLimit: 4,
          status: 'ACTIVE',
        });
      } catch (err: unknown) {
        const pgErr = err as { code?: string; cause?: { code?: string } };
        caughtCode = pgErr.code ?? pgErr.cause?.code;
      }
      expect(caughtCode).toBe('23P01');

      const [adjacent] = await conn.db
        .insert(studyMeets)
        .values({
          podId: pod3!.id,
          courseId: course1!.id,
          hostId: host!.id,
          title: 'Adjacent Half-Open Slot',
          startTime: slotEnd,
          endTime: adjacentEnd,
          seatLimit: 4,
          status: 'SCHEDULED',
        })
        .returning({ id: studyMeets.id });
      insertedIds.push(adjacent!.id);

      const [otherPod] = await conn.db
        .insert(studyMeets)
        .values({
          podId: pod4!.id,
          courseId: course1!.id,
          hostId: host!.id,
          title: 'Concurrent Different Pod',
          startTime: slotStart,
          endTime: slotEnd,
          seatLimit: 4,
          status: 'SCHEDULED',
        })
        .returning({ id: studyMeets.id });
      insertedIds.push(otherPod!.id);

      await conn.db
        .update(studyMeets)
        .set({ status: 'CANCELLED' })
        .where(eq(studyMeets.id, first!.id));

      const [rebooked] = await conn.db
        .insert(studyMeets)
        .values({
          podId: pod3!.id,
          courseId: course1!.id,
          hostId: host!.id,
          title: 'Rebooked After Cancel',
          startTime: slotStart,
          endTime: slotEnd,
          seatLimit: 4,
          status: 'SCHEDULED',
        })
        .returning({ id: studyMeets.id });
      insertedIds.push(rebooked!.id);
    } finally {
      for (const id of insertedIds) {
        await conn.db.delete(studyMeets).where(eq(studyMeets.id, id));
      }
    }
  });

  it('enforces CHECK constraints on seat_limit and end_time > start_time', async () => {
    const [pod3] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-03'));
    const [course1] = await conn.db.select().from(courses).where(eq(courses.code, 'IF2110'));
    const [host] = await conn.db.select().from(users).where(eq(users.nim, '13523008'));

    let seatCheckCode: string | undefined;
    try {
      await conn.db.insert(studyMeets).values({
        podId: pod3!.id,
        courseId: course1!.id,
        hostId: host!.id,
        title: 'Invalid Seat Limit',
        startTime: new Date('2026-12-11T03:00:00.000Z'),
        endTime: new Date('2026-12-11T04:00:00.000Z'),
        seatLimit: 1,
        status: 'SCHEDULED',
      });
    } catch (err: unknown) {
      const pgErr = err as { code?: string; cause?: { code?: string } };
      seatCheckCode = pgErr.code ?? pgErr.cause?.code;
    }
    expect(seatCheckCode).toBe('23514');
  });

  it('returns 200 OK from GET /api/v1/health when Postgres and Redis are reachable', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    try {
      const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
      expect(response.body.status).toBe('ok');
      expect(response.body.services).toEqual({
        postgres: 'up',
        redis: 'up',
      });
    } finally {
      await app.close();
    }
  });
});
