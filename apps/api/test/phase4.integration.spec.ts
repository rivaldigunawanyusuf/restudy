import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type CheckinResponse,
  ErrorCode,
  type HostQrResponse,
  type KioskDemoLinkItem,
  type KioskPodStateResponse,
  MEET_LIFECYCLE_JOBS,
  SOCKET_EVENTS,
  SOCKET_NAMESPACE,
  type ToggleChecklistResponse,
  generateRotatingQrToken,
} from '@restudy/shared';
import { eq, inArray } from 'drizzle-orm';
import { io } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv, resetEnvCache } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import {
  courses,
  meetChecklistItems,
  meetParticipants,
  pods,
  studyMeets,
  syllabusTopics,
  userCourses,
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

describe('Phase 4 Integration: Kiosk QR, Geofence Check-In, Socket.IO & BullMQ Auto-Release', () => {
  let app: INestApplication;
  let conn: DatabaseConnection;
  let lifecycleService: LifecycleService;
  let basePort = 0;
  const createdMeetIds: string[] = [];

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123!' })
      .expect(200);
    return res.body.accessToken as string;
  }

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
    await app.listen(0);
    const addr = app.getHttpServer().address();
    basePort = typeof addr === 'object' && addr ? addr.port : 4001;
    lifecycleService = app.get(LifecycleService);
  });

  afterAll(async () => {
    if (conn) {
      if (createdMeetIds.length > 0) {
        await conn.db.delete(studyMeets).where(inArray(studyMeets.id, createdMeetIds));
      }
      await conn.db
        .update(users)
        .set({
          reliabilityScore: 100,
          consecutiveNoShows: 0,
          bookingCooldownUntil: null,
        })
        .where(eq(users.email, 'farhan.hakim@std.itb.ac.id'));
    }
    if (app) {
      await app.close();
    }
    if (conn) {
      await conn.pool.end();
    }
  });

  it('serves dynamic rotating kiosk QR and enforces host GPS geofence on fallback QR', async () => {
    const server = app.getHttpServer();
    const demoLinks = (await request(server).get('/api/v1/kiosk/demo-links').expect(200))
      .body as KioskDemoLinkItem[];
    expect(demoLinks).toHaveLength(8);

    const pod1Link = demoLinks.find((l) => l.code === 'POD-01')!;
    const state = (
      await request(server)
        .get(`/api/v1/kiosk/pods/${pod1Link.podId}/state?token=${pod1Link.kioskToken}`)
        .expect(200)
    ).body as KioskPodStateResponse;

    expect(state.qr.token).toMatch(new RegExp(`^RST1:${pod1Link.podId}:\\d+:[0-9a-f]{16}$`));
    expect(state.qr.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    await request(server)
      .get(`/api/v1/kiosk/pods/${pod1Link.podId}/state?token=wrong-token`)
      .expect(401);

    const [pod3] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-03'));
    const [course] = await conn.db.select().from(courses).where(eq(courses.code, 'IF2110'));
    const [host] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, 'alya.rahma@std.itb.ac.id'));

    const now = Date.now();
    const [meet] = await conn.db
      .insert(studyMeets)
      .values({
        podId: pod3!.id,
        courseId: course!.id,
        hostId: host!.id,
        title: 'Host Fallback Geofence Test',
        startTime: new Date(now - 2 * 60_000),
        endTime: new Date(now + 58 * 60_000),
        seatLimit: 4,
        status: 'CHECKIN_OPEN',
      })
      .returning();
    createdMeetIds.push(meet!.id);

    await conn.db.insert(meetParticipants).values({
      meetId: meet!.id,
      userId: host!.id,
      status: 'CONFIRMED',
    });

    const hostToken = await loginAs('alya.rahma@std.itb.ac.id');

    const outsideRes = await request(server)
      .get(`/api/v1/meets/${meet!.id}/host-qr?lat=-6.912&lng=107.63`)
      .set('Authorization', `Bearer ${hostToken}`)
      .expect(403);
    expect(outsideRes.body.error.code).toBe(ErrorCode.GEOFENCE_OUT_OF_RANGE);

    const insideRes = (
      await request(server)
        .get(`/api/v1/meets/${meet!.id}/host-qr?lat=-6.8906&lng=107.6105`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200)
    ).body as HostQrResponse;
    expect(insideRes.podId).toBe(pod3!.id);
    expect(insideRes.qr.token.startsWith(`RST1:${pod3!.id}:`)).toBe(true);
  });

  it('validates rotating QR, Haversine geofence, checked-in checklist guard, and real-time Socket.IO events', async () => {
    const server = app.getHttpServer();
    const [pod4] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-04'));
    const [pod5] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-05'));
    const [course] = await conn.db.select().from(courses).where(eq(courses.code, 'IF2110'));
    const [topic] = await conn.db
      .select()
      .from(syllabusTopics)
      .where(eq(syllabusTopics.courseId, course!.id));
    const [host] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, 'bagas.pratama@std.itb.ac.id'));
    const [member] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, 'nawal.alhamid@std.itb.ac.id'));

    const now = Date.now();
    const [meet] = await conn.db
      .insert(studyMeets)
      .values({
        podId: pod4!.id,
        courseId: course!.id,
        hostId: host!.id,
        title: 'Realtime QR Check-In & Checklist Test',
        startTime: new Date(now - 2 * 60_000),
        endTime: new Date(now + 58 * 60_000),
        seatLimit: 4,
        status: 'CHECKIN_OPEN',
      })
      .returning();
    createdMeetIds.push(meet!.id);

    const [checklistItem] = await conn.db
      .insert(meetChecklistItems)
      .values({
        meetId: meet!.id,
        syllabusTopicId: topic!.id,
        isCompleted: false,
      })
      .returning();

    await conn.db.insert(meetParticipants).values([
      { meetId: meet!.id, userId: host!.id, status: 'CONFIRMED' },
      { meetId: meet!.id, userId: member!.id, status: 'CONFIRMED' },
    ]);

    const hostToken = await loginAs('bagas.pratama@std.itb.ac.id');
    const memberToken = await loginAs('nawal.alhamid@std.itb.ac.id');

    const validQr = await generateRotatingQrToken(pod4!.id, pod4!.qrSecret, now);
    const prevStepQr = await generateRotatingQrToken(pod4!.id, pod4!.qrSecret, now - 30_000);
    const expiredQr = await generateRotatingQrToken(pod4!.id, pod4!.qrSecret, now - 120_000);
    const wrongPodQr = await generateRotatingQrToken(pod5!.id, pod5!.qrSecret, now);
    const tamperedToken = `${validQr.token.slice(0, -1)}${validQr.token.endsWith('a') ? 'b' : 'a'}`;

    const tamperedRes = await request(server)
      .post(`/api/v1/meets/${meet!.id}/checkin`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ token: tamperedToken, lat: -6.8906, lng: 107.6105 })
      .expect(400);
    expect(tamperedRes.body.error.code).toBe(ErrorCode.QR_INVALID);

    const wrongPodRes = await request(server)
      .post(`/api/v1/meets/${meet!.id}/checkin`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ token: wrongPodQr.token, lat: -6.8906, lng: 107.6105 })
      .expect(400);
    expect(wrongPodRes.body.error.code).toBe(ErrorCode.QR_INVALID);

    const expiredRes = await request(server)
      .post(`/api/v1/meets/${meet!.id}/checkin`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ token: expiredQr.token, lat: -6.8906, lng: 107.6105 })
      .expect(400);
    expect(expiredRes.body.error.code).toBe(ErrorCode.QR_EXPIRED);

    const farGeoRes = await request(server)
      .post(`/api/v1/meets/${meet!.id}/checkin`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ token: validQr.token, lat: -6.912, lng: 107.63, accuracy: 20 })
      .expect(403);
    expect(farGeoRes.body.error.code).toBe(ErrorCode.GEOFENCE_OUT_OF_RANGE);

    // Connect real Socket.IO client to /ws namespace and subscribe to meet room
    const socket = io(`http://127.0.0.1:${basePort}${SOCKET_NAMESPACE}`, {
      transports: ['websocket'],
    });
    const receivedChecklistEvents: Array<{ itemId: string; isCompleted: boolean }> = [];
    const receivedCheckinEvents: Array<{ userId: string; checkedInCount: number }> = [];

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
      socket.on('connect', () => {
        socket.emit('subscribe:meet', { meetId: meet!.id }, (ack: { ok: boolean }) => {
          clearTimeout(timer);
          if (ack?.ok) resolve();
          else reject(new Error('Failed to subscribe meet room'));
        });
      });
    });

    socket.on(SOCKET_EVENTS.CHECKLIST_TOGGLED, (payload) => {
      receivedChecklistEvents.push(payload);
    });
    socket.on(SOCKET_EVENTS.MEET_CHECKIN_RECORDED, (payload) => {
      receivedCheckinEvents.push(payload);
    });

    try {
      // Unchecked-in member cannot toggle checklist
      await request(server)
        .patch(`/api/v1/meets/${meet!.id}/checklist/${checklistItem!.id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ isCompleted: true })
        .expect(403);

      // Host checks in with previous-step QR tolerance inside Labtek V geofence
      const hostCheckin = (
        await request(server)
          .post(`/api/v1/meets/${meet!.id}/checkin`)
          .set('Authorization', `Bearer ${hostToken}`)
          .send({ token: prevStepQr.token, lat: -6.8909, lng: 107.6106, accuracy: 15 })
          .expect(201)
      ).body as CheckinResponse;

      expect(hostCheckin.alreadyCheckedIn).toBe(false);
      expect(hostCheckin.checkedInCount).toBe(1);
      expect(hostCheckin.distanceMeters).toBeLessThan(150);
      expect(hostCheckin.meet.status).toBe('ACTIVE');

      // Checked-in host toggles checklist -> persists & emits real-time Socket.IO event
      const toggleRes = (
        await request(server)
          .patch(`/api/v1/meets/${meet!.id}/checklist/${checklistItem!.id}`)
          .set('Authorization', `Bearer ${hostToken}`)
          .send({ isCompleted: true })
          .expect(200)
      ).body as ToggleChecklistResponse;

      expect(toggleRes.isCompleted).toBe(true);
      expect(toggleRes.completedBy).toBe(host!.id);

      const gotSocketBroadcast = await waitForCondition(
        async () =>
          receivedChecklistEvents.some(
            (e) => e.itemId === checklistItem!.id && e.isCompleted === true,
          ) && receivedCheckinEvents.some((e) => e.userId === host!.id),
      );
      expect(gotSocketBroadcast).toBe(true);
    } finally {
      socket.disconnect();
    }
  });

  it('executes BullMQ auto-release-check worker, penalizes host, and enforces 24h cooldown on 2nd no-show', async () => {
    const [pod6] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-06'));
    const [pod7] = await conn.db.select().from(pods).where(eq(pods.code, 'POD-07'));
    const [course] = await conn.db.select().from(courses).where(eq(courses.code, 'IF2120'));
    const [host] = await conn.db
      .select()
      .from(users)
      .where(eq(users.email, 'farhan.hakim@std.itb.ac.id'));

    await conn.db
      .update(users)
      .set({ reliabilityScore: 100, consecutiveNoShows: 0, bookingCooldownUntil: null })
      .where(eq(users.id, host!.id));

    const now = Date.now();
    const [meet1] = await conn.db
      .insert(studyMeets)
      .values({
        podId: pod6!.id,
        courseId: course!.id,
        hostId: host!.id,
        title: 'BullMQ Auto Release #1',
        startTime: new Date(now - 11 * 60_000),
        endTime: new Date(now + 49 * 60_000),
        seatLimit: 4,
        status: 'CHECKIN_OPEN',
      })
      .returning();
    createdMeetIds.push(meet1!.id);

    await conn.db.insert(meetParticipants).values({
      meetId: meet1!.id,
      userId: host!.id,
      status: 'CONFIRMED',
    });

    await lifecycleService.enqueueImmediateJob(MEET_LIFECYCLE_JOBS.AUTO_RELEASE_CHECK, meet1!.id);

    const released1 = await waitForCondition(async () => {
      const [row] = await conn.db
        .select({ status: studyMeets.status })
        .from(studyMeets)
        .where(eq(studyMeets.id, meet1!.id));
      return row?.status === 'AUTO_RELEASED';
    });
    expect(released1).toBe(true);

    const [hostAfter1] = await conn.db.select().from(users).where(eq(users.id, host!.id));
    expect(hostAfter1!.reliabilityScore).toBe(85);
    expect(hostAfter1!.consecutiveNoShows).toBe(1);
    expect(hostAfter1!.bookingCooldownUntil).toBeNull();

    const [meet2] = await conn.db
      .insert(studyMeets)
      .values({
        podId: pod7!.id,
        courseId: course!.id,
        hostId: host!.id,
        title: 'BullMQ Auto Release #2 Cooldown Trigger',
        startTime: new Date(now - 12 * 60_000),
        endTime: new Date(now + 48 * 60_000),
        seatLimit: 4,
        status: 'CHECKIN_OPEN',
      })
      .returning();
    createdMeetIds.push(meet2!.id);

    await conn.db.insert(meetParticipants).values({
      meetId: meet2!.id,
      userId: host!.id,
      status: 'CONFIRMED',
    });

    await lifecycleService.enqueueImmediateJob(MEET_LIFECYCLE_JOBS.AUTO_RELEASE_CHECK, meet2!.id);

    const released2 = await waitForCondition(async () => {
      const [row] = await conn.db
        .select({ status: studyMeets.status })
        .from(studyMeets)
        .where(eq(studyMeets.id, meet2!.id));
      return row?.status === 'AUTO_RELEASED';
    });
    expect(released2).toBe(true);

    const [hostAfter2] = await conn.db.select().from(users).where(eq(users.id, host!.id));
    expect(hostAfter2!.reliabilityScore).toBe(70);
    expect(hostAfter2!.consecutiveNoShows).toBe(2);
    expect(hostAfter2!.bookingCooldownUntil).not.toBeNull();
    expect(hostAfter2!.bookingCooldownUntil!.getTime()).toBeGreaterThan(Date.now());
  });
});
