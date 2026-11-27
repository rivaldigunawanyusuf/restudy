import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type CourseWithTopics,
  ErrorCode,
  type JoinMeetResponse,
  type LeaveMeetResponse,
  type MeetDetailSummary,
  type PodLiveResponse,
  type PresignPdfUploadResponse,
  formatWibDate,
  wibDateTimeToUtc,
} from '@restudy/shared';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv, resetEnvCache } from '../src/config/env';
import { createDatabaseConnection, type DatabaseConnection } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { meetParticipants, studyMeets, userCourses, users } from '../src/db/schema';
import { seedDatabase } from '../src/db/seed';

const env = loadEnv();

function sampleMcq(label: string, topicId: string) {
  return {
    syllabusTopicId: topicId,
    questionText: `Which statement accurately describes ${label} in data structures?`,
    optionA: `${label} runs in O(log n) amortized time`,
    optionB: `${label} always forbids duplicates`,
    optionC: `${label} uses constant zero memory`,
    optionD: `${label} only works on unsorted floats`,
    correctOption: 'A' as const,
    explanation: `Balanced structures guarantee logarithmic height for ${label}.`,
  };
}

describe('Phase 3 Integration: Meet Creation, Concurrency Seat Locking & Guardrails', () => {
  let app: INestApplication;
  let conn: DatabaseConnection;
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
    await app.init();
  });

  afterAll(async () => {
    if (conn) {
      if (createdMeetIds.length > 0) {
        await conn.db.delete(studyMeets).where(inArray(studyMeets.id, createdMeetIds));
      }
      await conn.db
        .update(users)
        .set({ bookingCooldownUntil: null, reliabilityScore: 100 })
        .where(eq(users.email, 'bagas.pratama@std.itb.ac.id'));
      await conn.db
        .update(users)
        .set({ reliabilityScore: 100 })
        .where(eq(users.email, 'kevin.tanaka@std.itb.ac.id'));
    }
    if (app) {
      await app.close();
    }
    if (conn) {
      await conn.pool.end();
    }
  });

  it('creates a study meet, enforces DB 23P01 pod conflict, and rejects out-of-hours slots', async () => {
    const server = app.getHttpServer();
    const hostToken = await loginAs('alya.rahma@std.itb.ac.id');

    const [liveRes, coursesRes] = await Promise.all([
      request(server).get('/api/v1/pods/live').expect(200),
      request(server).get('/api/v1/courses').expect(200),
    ]);

    const live = liveRes.body as PodLiveResponse;
    const courses = coursesRes.body as CourseWithTopics[];
    const pod3 = live.pods.find((p) => p.code === 'POD-03')!;
    const if2110 = courses.find((c) => c.code === 'IF2110')!;
    const topicId = if2110.topics[0]!.id;

    const targetDate = formatWibDate(new Date(Date.now() + 3 * 86_400_000));
    const startUtc = wibDateTimeToUtc(targetDate, '10:00').toISOString();
    const endUtc = wibDateTimeToUtc(targetDate, '11:30').toISOString();

    const createRes = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        podId: pod3.id,
        courseId: if2110.id,
        title: 'IF2110 Club Asymptotic Deep Sprint',
        goalNote: 'Practice Master Theorem recurrences together.',
        startTime: startUtc,
        endTime: endUtc,
        seatLimit: 4,
        comfortTags: ['SILENT_FOCUS'],
        vibePreset: 'EXAM_DRILL',
        isClubFeatured: true,
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('Master Theorem', topicId),
      })
      .expect(201);

    const created = createRes.body as MeetDetailSummary;
    createdMeetIds.push(created.id);
    expect(created.confirmedCount).toBe(1);
    expect(created.isClubFeatured).toBe(true);
    expect(created.mcqCount).toBe(1);

    const otherHostToken = await loginAs('rivaldi.yusuf@std.itb.ac.id');
    const overlapRes = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${otherHostToken}`)
      .send({
        podId: pod3.id,
        courseId: if2110.id,
        title: 'Conflicting Pod 3 Request',
        startTime: wibDateTimeToUtc(targetDate, '10:30').toISOString(),
        endTime: wibDateTimeToUtc(targetDate, '12:00').toISOString(),
        seatLimit: 4,
        comfortTags: [],
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('Overlap Check', topicId),
      })
      .expect(409);

    expect(overlapRes.body.error.code).toBe(ErrorCode.POD_CONFLICT);

    const afterHoursRes = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${otherHostToken}`)
      .send({
        podId: pod3.id,
        courseId: if2110.id,
        title: 'Late Night Pod Request',
        startTime: wibDateTimeToUtc(targetDate, '17:30').toISOString(),
        endTime: wibDateTimeToUtc(targetDate, '19:00').toISOString(),
        seatLimit: 4,
        comfortTags: [],
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('After Hours', topicId),
      })
      .expect(400);

    expect(afterHoursRes.body.error.code).toBe(ErrorCode.OUTSIDE_OPERATING_HOURS);
  });

  it('handles 10 concurrent joins for 2 open seats cleanly with FOR UPDATE locking & FIFO promotion', async () => {
    const server = app.getHttpServer();
    const hostToken = await loginAs('bagas.pratama@std.itb.ac.id');

    const [liveRes, coursesRes] = await Promise.all([
      request(server).get('/api/v1/pods/live').expect(200),
      request(server).get('/api/v1/courses').expect(200),
    ]);
    const pod4 = (liveRes.body as PodLiveResponse).pods.find((p) => p.code === 'POD-04')!;
    const if2110 = (coursesRes.body as CourseWithTopics[]).find((c) => c.code === 'IF2110')!;
    const topicId = if2110.topics[1]!.id;

    const targetDate = formatWibDate(new Date(Date.now() + 4 * 86_400_000));
    const createRes = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        podId: pod4.id,
        courseId: if2110.id,
        title: 'Concurrency Race Pod 4 Session',
        startTime: wibDateTimeToUtc(targetDate, '13:00').toISOString(),
        endTime: wibDateTimeToUtc(targetDate, '14:30').toISOString(),
        seatLimit: 3, // Host is #1 -> exactly 2 remaining confirmed seats!
        comfortTags: [],
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('Host Question', topicId),
      })
      .expect(201);

    const meetId = (createRes.body as MeetDetailSummary).id;
    createdMeetIds.push(meetId);

    const racerEmails = [
      'nawal.alhamid@std.itb.ac.id',
      'hella.pratiwi@std.itb.ac.id',
      'alya.rahma@std.itb.ac.id',
      'nadia.putri@std.itb.ac.id',
      'siti.zahra@std.itb.ac.id',
      'clara.wijaya@std.itb.ac.id',
      'rivaldi.yusuf@std.itb.ac.id',
      'dimas.saputra@std.itb.ac.id',
      'farhan.hakim@std.itb.ac.id',
      'rafi.maulana@std.itb.ac.id',
    ];
    const racerTokens = await Promise.all(racerEmails.map((email) => loginAs(email)));

    const joinResponses = await Promise.all(
      racerTokens.map((token, idx) =>
        request(server)
          .post(`/api/v1/meets/${meetId}/join`)
          .set('Authorization', `Bearer ${token}`)
          .send({ mcq: sampleMcq(`Racer ${idx + 1}`, topicId) }),
      ),
    );

    for (const res of joinResponses) {
      expect(res.status).toBe(201);
    }

    const joinedPayloads = joinResponses.map((r) => r.body as JoinMeetResponse);
    const confirmedJoiners = joinedPayloads.filter((p) => p.participantStatus === 'CONFIRMED');
    const waitlistedJoiners = joinedPayloads.filter((p) => p.participantStatus === 'WAITLISTED');

    expect(confirmedJoiners).toHaveLength(2);
    expect(waitlistedJoiners).toHaveLength(8);
    expect(
      waitlistedJoiners.map((w) => w.waitlistPosition).sort((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    const detailAfterRace = (
      await request(server)
        .get(`/api/v1/meets/${meetId}`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200)
    ).body as MeetDetailSummary;

    expect(detailAfterRace.confirmedCount).toBe(3);
    expect(detailAfterRace.waitlistCount).toBe(8);
    expect(detailAfterRace.mcqCount).toBe(11);

    // Find which racer got CONFIRMED and which racer got waitlistPosition = 1
    const confirmedNonHost = detailAfterRace.confirmedRoster.find((m) => !m.isHost)!;
    const firstWaitlisted = detailAfterRace.waitlistRoster.find((m) => m.waitlistPosition === 1)!;

    const [leavingUser] = await conn.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, confirmedNonHost.userId));
    const leavingToken = await loginAs(leavingUser!.email);

    const leaveRes = (
      await request(server)
        .delete(`/api/v1/meets/${meetId}/leave`)
        .set('Authorization', `Bearer ${leavingToken}`)
        .expect(200)
    ).body as LeaveMeetResponse;

    expect(leaveRes.action).toBe('LEFT_MEET');
    expect(leaveRes.promotedUserId).toBe(firstWaitlisted.userId);

    const detailAfterLeave = (
      await request(server)
        .get(`/api/v1/meets/${meetId}`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200)
    ).body as MeetDetailSummary;

    expect(detailAfterLeave.confirmedCount).toBe(3);
    expect(detailAfterLeave.waitlistCount).toBe(7);
    expect(
      detailAfterLeave.confirmedRoster.some((m) => m.userId === firstWaitlisted.userId),
    ).toBe(true);
    expect(detailAfterLeave.waitlistRoster.map((m) => m.waitlistPosition)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it('enforces comfort filters, cooldown, overlapping user bookings, privacy, and H-30m cancel penalty', async () => {
    const server = app.getHttpServer();
    const femaleHostToken = await loginAs('nawal.alhamid@std.itb.ac.id');
    const maleStudentToken = await loginAs('kevin.tanaka@std.itb.ac.id');
    const mentorToken = await loginAs('mentor.laras@itb.ac.id');

    const [liveRes, coursesRes] = await Promise.all([
      request(server).get('/api/v1/pods/live').expect(200),
      request(server).get('/api/v1/courses').expect(200),
    ]);
    const podsList = (liveRes.body as PodLiveResponse).pods;
    const pod6 = podsList.find((p) => p.code === 'POD-06')!;
    const pod7 = podsList.find((p) => p.code === 'POD-07')!;
    const if2120 = (coursesRes.body as CourseWithTopics[]).find((c) => c.code === 'IF2120')!;
    const topicId = if2120.topics[0]!.id;

    const targetDate = formatWibDate(new Date(Date.now() + 5 * 86_400_000));

    // Male student cannot create PEER_MENTOR_ASSISTED meet
    const mentorDeny = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${maleStudentToken}`)
      .send({
        podId: pod6.id,
        courseId: if2120.id,
        title: 'Unauthorized Mentor Tag Attempt',
        startTime: wibDateTimeToUtc(targetDate, '10:00').toISOString(),
        endTime: wibDateTimeToUtc(targetDate, '11:00').toISOString(),
        seatLimit: 4,
        comfortTags: ['PEER_MENTOR_ASSISTED'],
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('Mentor Rule', topicId),
      })
      .expect(403);
    expect(mentorDeny.body.error.code).toBe(ErrorCode.COMFORT_FILTER_DENIED);

    // Verified female creates GIRLS_ONLY meet
    const girlsMeet = (
      await request(server)
        .post('/api/v1/meets')
        .set('Authorization', `Bearer ${femaleHostToken}`)
        .send({
          podId: pod6.id,
          courseId: if2120.id,
          title: 'Girls Only Discrete Induction Circle',
          startTime: wibDateTimeToUtc(targetDate, '10:00').toISOString(),
          endTime: wibDateTimeToUtc(targetDate, '11:30').toISOString(),
          seatLimit: 4,
          comfortTags: ['GIRLS_ONLY'],
          syllabusTopicIds: [topicId],
          initialMcq: sampleMcq('Induction Base Case', topicId),
        })
        .expect(201)
    ).body as MeetDetailSummary;
    createdMeetIds.push(girlsMeet.id);

    // Privacy invariant: roster members must never include gender, email, or nim
    for (const member of girlsMeet.confirmedRoster) {
      expect(member).not.toHaveProperty('gender');
      expect(member).not.toHaveProperty('email');
      expect(member).not.toHaveProperty('nim');
    }

    // Male student rejected from joining GIRLS_ONLY
    const maleJoinDeny = await request(server)
      .post(`/api/v1/meets/${girlsMeet.id}/join`)
      .set('Authorization', `Bearer ${maleStudentToken}`)
      .send({ mcq: sampleMcq('Male Gate Check', topicId) })
      .expect(403);
    expect(maleJoinDeny.body.error.code).toBe(ErrorCode.COMFORT_FILTER_DENIED);

    // Mentor creates overlapping open meet in Pod 7; Nawal cannot double-book her own schedule
    const openMeet = (
      await request(server)
        .post('/api/v1/meets')
        .set('Authorization', `Bearer ${mentorToken}`)
        .send({
          podId: pod7.id,
          courseId: if2120.id,
          title: 'Concurrent Mentor Clinic Pod 7',
          startTime: wibDateTimeToUtc(targetDate, '10:30').toISOString(),
          endTime: wibDateTimeToUtc(targetDate, '12:00').toISOString(),
          seatLimit: 4,
          comfortTags: ['PEER_MENTOR_ASSISTED'],
          syllabusTopicIds: [topicId],
          initialMcq: sampleMcq('Overlap Time', topicId),
        })
        .expect(201)
    ).body as MeetDetailSummary;
    createdMeetIds.push(openMeet.id);

    const overlapJoin = await request(server)
      .post(`/api/v1/meets/${openMeet.id}/join`)
      .set('Authorization', `Bearer ${femaleHostToken}`)
      .send({ mcq: sampleMcq('Schedule Conflict', topicId) })
      .expect(409);
    expect(overlapJoin.body.error.code).toBe(ErrorCode.OVERLAPPING_USER_MEET);

    // Cooldown rejection when user has future bookingCooldownUntil
    await conn.db
      .update(users)
      .set({ bookingCooldownUntil: new Date(Date.now() + 3_600_000) })
      .where(eq(users.email, 'bagas.pratama@std.itb.ac.id'));

    const cooldownToken = await loginAs('bagas.pratama@std.itb.ac.id');
    const cooldownDeny = await request(server)
      .post('/api/v1/meets')
      .set('Authorization', `Bearer ${cooldownToken}`)
      .send({
        podId: pod7.id,
        courseId: if2120.id,
        title: 'Cooldown Host Attempt',
        startTime: wibDateTimeToUtc(targetDate, '15:00').toISOString(),
        endTime: wibDateTimeToUtc(targetDate, '16:00').toISOString(),
        seatLimit: 4,
        comfortTags: [],
        syllabusTopicIds: [topicId],
        initialMcq: sampleMcq('Cooldown', topicId),
      })
      .expect(403);
    expect(cooldownDeny.body.error.code).toBe(ErrorCode.COOLDOWN_ACTIVE);

    // Host early cancel (>30m ahead) incurs 0 penalty
    const earlyCancel = (
      await request(server)
        .delete(`/api/v1/meets/${girlsMeet.id}/leave`)
        .set('Authorization', `Bearer ${femaleHostToken}`)
        .expect(200)
    ).body as LeaveMeetResponse;
    expect(earlyCancel.action).toBe('MEET_CANCELLED');
    expect(earlyCancel.reliabilityPenaltyApplied).toBe(0);

    // Host late cancel (<30m before startTime) deducts 5 reliability points (test directly via inserted near-term meet)
    const [kevinRow] = await conn.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'kevin.tanaka@std.itb.ac.id'));
    const nearStart = new Date(Date.now() + 10 * 60_000);
    const nearEnd = new Date(nearStart.getTime() + 60 * 60_000);
    const [nearMeet] = await conn.db
      .insert(studyMeets)
      .values({
        podId: pod6.id,
        courseId: if2120.id,
        hostId: kevinRow!.id,
        title: 'Imminent Cancel Penalty Test',
        startTime: nearStart,
        endTime: nearEnd,
        seatLimit: 4,
        comfortTags: [],
        status: 'SCHEDULED',
      })
      .returning({ id: studyMeets.id });
    createdMeetIds.push(nearMeet!.id);
    await conn.db.insert(meetParticipants).values({
      meetId: nearMeet!.id,
      userId: kevinRow!.id,
      status: 'CONFIRMED',
    });

    const lateCancel = (
      await request(server)
        .delete(`/api/v1/meets/${nearMeet!.id}/leave`)
        .set('Authorization', `Bearer ${maleStudentToken}`)
        .expect(200)
    ).body as LeaveMeetResponse;
    expect(lateCancel.action).toBe('MEET_CANCELLED');
    expect(lateCancel.reliabilityPenaltyApplied).toBe(5);

    const [kevinAfter] = await conn.db
      .select({ reliabilityScore: users.reliabilityScore })
      .from(users)
      .where(eq(users.id, kevinRow!.id));
    expect(kevinAfter!.reliabilityScore).toBe(95);
  });

  it('attaches verified PDFs and HTTPS links to a meet up to the 3-material limit', async () => {
    const server = app.getHttpServer();
    const hostToken = await loginAs('nawal.alhamid@std.itb.ac.id');

    const [liveRes, coursesRes] = await Promise.all([
      request(server).get('/api/v1/pods/live').expect(200),
      request(server).get('/api/v1/courses').expect(200),
    ]);
    const pod8 = (liveRes.body as PodLiveResponse).pods.find((p) => p.code === 'POD-08')!;
    const ma1101 = (coursesRes.body as CourseWithTopics[]).find((c) => c.code === 'MA1101')!;
    const topicId = ma1101.topics[0]!.id;

    const targetDate = formatWibDate(new Date(Date.now() + 6 * 86_400_000));
    const meet = (
      await request(server)
        .post('/api/v1/meets')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          podId: pod8.id,
          courseId: ma1101.id,
          title: 'MA1101 Materials Attachment Check',
          startTime: wibDateTimeToUtc(targetDate, '14:00').toISOString(),
          endTime: wibDateTimeToUtc(targetDate, '15:00').toISOString(),
          seatLimit: 4,
          comfortTags: [],
          syllabusTopicIds: [topicId],
          initialMcq: sampleMcq('Limits', topicId),
        })
        .expect(201)
    ).body as MeetDetailSummary;
    createdMeetIds.push(meet.id);

    const presign = (
      await request(server)
        .post(`/api/v1/meets/${meet.id}/materials/presign`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          filename: 'ma1101-notes.pdf',
          contentType: 'application/pdf',
          sizeBytes: 256,
        })
        .expect(201)
    ).body as PresignPdfUploadResponse;

    const pdfBytes = Buffer.from('%PDF-1.7\n%Restudy Phase 3 Material\n', 'utf8');
    const uploadRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdfBytes,
    });
    expect(uploadRes.ok).toBe(true);

    const attachedPdf = await request(server)
      .post(`/api/v1/meets/${meet.id}/materials`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        type: 'PDF',
        title: 'Calculus Limits Cheat Sheet',
        fileKey: presign.fileKey,
      })
      .expect(201);
    expect(attachedPdf.body.hasFile).toBe(true);

    await request(server)
      .post(`/api/v1/meets/${meet.id}/materials`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        type: 'LINK',
        title: 'Slide Kuliah Minggu 2',
        externalUrl: 'https://ocw.example.ac.id/ma1101-week2',
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/meets/${meet.id}/materials`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        type: 'LINK',
        title: 'Bank Soal Kalkulus',
        externalUrl: 'https://ocw.example.ac.id/ma1101-bank-soal',
      })
      .expect(201);

    // 4th material must be rejected
    await request(server)
      .post(`/api/v1/meets/${meet.id}/materials`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        type: 'LINK',
        title: 'Extra Material Beyond Limit',
        externalUrl: 'https://ocw.example.ac.id/extra',
      })
      .expect(400);

    const downloadRes = await request(server)
      .get(`/api/v1/meets/${meet.id}/materials/${attachedPdf.body.id}/download`)
      .expect(200);
    expect(downloadRes.body.downloadUrl).toContain('restudy-materials');
  });
});
