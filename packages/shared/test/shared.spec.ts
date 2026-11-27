import { describe, expect, it } from 'vitest';
import {
  AttachMeetMaterialSchema,
  CreateMeetSchema,
  DEFAULT_CHECKIN_RADIUS_METERS,
  McqInputSchema,
  StudyVibePreset,
  evaluateGeofence,
  formatWibDate,
  formatWibTime,
  generateRotatingQrToken,
  haversineDistanceMeters,
  parseQrToken,
  validateOperatingHoursWib,
  verifyRotatingQrToken,
  wibDateTimeToUtc,
} from '../src/index.js';

describe('@restudy/shared geo helpers', () => {
  const labtekLat = -6.8906;
  const labtekLng = 107.6105;

  it('computes ~0m for identical coordinates and accurate nearby distance', () => {
    expect(haversineDistanceMeters(labtekLat, labtekLng, labtekLat, labtekLng)).toBe(0);
    const distance = haversineDistanceMeters(labtekLat, labtekLng, -6.8913, 107.6105);
    expect(distance).toBeGreaterThan(70);
    expect(distance).toBeLessThan(85);
  });

  it('caps reported GPS accuracy buffer at 50m', () => {
    const insideWithBuffer = evaluateGeofence({
      userLat: -6.8922,
      userLng: 107.6105,
      accuracyMeters: 250,
      buildingLat: labtekLat,
      buildingLng: labtekLng,
    });
    expect(insideWithBuffer.effectiveRadiusMeters).toBe(DEFAULT_CHECKIN_RADIUS_METERS + 50);
    expect(insideWithBuffer.allowed).toBe(true);

    const farOutside = evaluateGeofence({
      userLat: -6.9,
      userLng: 107.62,
      accuracyMeters: 500,
      buildingLat: labtekLat,
      buildingLng: labtekLng,
    });
    expect(farOutside.allowed).toBe(false);
    expect(farOutside.bypassed).toBe(false);
  });

  it('allows bypass when bypassGeo is true', () => {
    const result = evaluateGeofence({
      userLat: -6.95,
      userLng: 107.65,
      buildingLat: labtekLat,
      buildingLng: labtekLng,
      bypassGeo: true,
    });
    expect(result.allowed).toBe(true);
    expect(result.bypassed).toBe(true);
  });
});

describe('@restudy/shared rotating QR helpers', () => {
  const podId = '11111111-1111-4111-8111-111111111111';
  const secret = 'pod-01-secret-key';

  it('generates and verifies token within +/- 1 step tolerance', async () => {
    const now = 1_764_500_000_000;
    const { token } = await generateRotatingQrToken(podId, secret, now);
    const parsed = parseQrToken(token);
    expect(parsed?.podId).toBe(podId);

    const sameStep = await verifyRotatingQrToken({
      token,
      expectedPodId: podId,
      secret,
      nowMs: now,
    });
    expect(sameStep.valid).toBe(true);

    const nextStep = await verifyRotatingQrToken({
      token,
      expectedPodId: podId,
      secret,
      nowMs: now + 30_000,
    });
    expect(nextStep.valid).toBe(true);

    const expired = await verifyRotatingQrToken({
      token,
      expectedPodId: podId,
      secret,
      nowMs: now + 90_000,
    });
    expect(expired).toEqual({ valid: false, reason: 'EXPIRED' });
  });

  it('rejects tampered signature and wrong podId', async () => {
    const now = 1_764_500_000_000;
    const { token } = await generateRotatingQrToken(podId, secret, now);
    const tampered = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;

    expect(
      await verifyRotatingQrToken({
        token: tampered,
        expectedPodId: podId,
        secret,
        nowMs: now,
      }),
    ).toEqual({ valid: false, reason: 'BAD_SIGNATURE' });

    expect(
      await verifyRotatingQrToken({
        token,
        expectedPodId: '22222222-2222-4222-8222-222222222222',
        secret,
        nowMs: now,
      }),
    ).toEqual({ valid: false, reason: 'POD_MISMATCH' });
  });
});

describe('@restudy/shared WIB time & Zod schemas', () => {
  it('converts WIB dates to UTC and validates 09:00-18:00 operating hours', () => {
    const startUtc = wibDateTimeToUtc('2026-12-01', '09:00');
    const endUtc = wibDateTimeToUtc('2026-12-01', '11:00');

    expect(startUtc.toISOString()).toBe('2026-12-01T02:00:00.000Z');
    expect(formatWibDate(startUtc)).toBe('2026-12-01');
    expect(formatWibTime(startUtc)).toBe('09:00');
    expect(validateOperatingHoursWib(startUtc, endUtc).valid).toBe(true);

    const tooEarly = wibDateTimeToUtc('2026-12-01', '08:30');
    expect(validateOperatingHoursWib(tooEarly, endUtc).valid).toBe(false);

    const tooLate = wibDateTimeToUtc('2026-12-01', '18:30');
    expect(validateOperatingHoursWib(startUtc, tooLate).valid).toBe(false);
  });

  it('rejects duplicate MCQ options and enforces CreateMeetSchema bounds', () => {
    const dupMcq = McqInputSchema.safeParse({
      questionText: 'What is the time complexity of binary search on a sorted array?',
      optionA: 'O(log n)',
      optionB: 'o(log n)',
      optionC: 'O(n)',
      optionD: 'O(1)',
      correctOption: 'A',
    });
    expect(dupMcq.success).toBe(false);

    const validMeet = CreateMeetSchema.safeParse({
      podId: '11111111-1111-4111-8111-111111111111',
      courseId: '22222222-2222-4222-8222-222222222222',
      title: 'Binary Search & Recursion Drill',
      startTime: '2026-12-01T02:00:00.000Z',
      endTime: '2026-12-01T04:00:00.000Z',
      seatLimit: 4,
      comfortTags: ['SILENT_FOCUS'],
      syllabusTopicIds: ['33333333-3333-4333-8333-333333333333'],
      initialMcq: {
        questionText: 'What is the worst-case time complexity of binary search?',
        optionA: 'O(1)',
        optionB: 'O(log n)',
        optionC: 'O(n)',
        optionD: 'O(n log n)',
        correctOption: 'B',
      },
    });
    expect(validMeet.success).toBe(true);
    if (validMeet.success) {
      expect(validMeet.data.vibePreset).toBe(StudyVibePreset.EXAM_DRILL);
      expect(validMeet.data.isClubFeatured).toBe(false);
    }

    const validLink = AttachMeetMaterialSchema.safeParse({
      type: 'LINK',
      title: 'IF2110 Past Exam Drive',
      externalUrl: 'https://ocw.example.ac.id/if2110-uts.pdf',
    });
    expect(validLink.success).toBe(true);

    const invalidHttpLink = AttachMeetMaterialSchema.safeParse({
      type: 'LINK',
      title: 'Insecure Link',
      externalUrl: 'http://insecure.example.com/file',
    });
    expect(invalidHttpLink.success).toBe(false);
  });
});
