import {
  ComfortTag,
  ErrorCode,
  Gender,
  MAX_PDF_BYTES,
  MeetStatus,
  PodLiveStatus,
  UserRole,
  wibDateTimeToUtc,
} from '@restudy/shared';
import { describe, expect, it } from 'vitest';
import { evaluateComfortEligibility } from '../src/auth/comfort-policy';
import {
  computeDailyPodSlots,
  computePodLiveStatus,
  findNextFreeSlotWib,
  isTimeWithinOperatingHoursWib,
} from '../src/pods/pods.calculator';
import {
  hasPdfMagicBytes,
  isAllowedPdfSize,
  sanitizePdfFilename,
} from '../src/storage/storage.utils';

describe('Phase 2 Unit: Comfort Eligibility Policy', () => {
  it('enforces GIRLS_ONLY for FEMALE users and rejects MALE/UNSPECIFIED/anonymous', () => {
    expect(
      evaluateComfortEligibility(
        { role: UserRole.STUDENT, gender: Gender.FEMALE },
        [ComfortTag.GIRLS_ONLY],
        'JOIN',
      ).eligible,
    ).toBe(true);

    const maleResult = evaluateComfortEligibility(
      { role: UserRole.STUDENT, gender: Gender.MALE },
      [ComfortTag.GIRLS_ONLY],
      'JOIN',
    );
    expect(maleResult.eligible).toBe(false);
    expect(maleResult.code).toBe(ErrorCode.COMFORT_FILTER_DENIED);

    expect(
      evaluateComfortEligibility(null, [ComfortTag.GIRLS_ONLY], 'JOIN').eligible,
    ).toBe(false);
  });

  it('restricts PEER_MENTOR_ASSISTED hosting to PEER_MENTOR and blocks CAMPUS_STAFF from joining', () => {
    expect(
      evaluateComfortEligibility(
        { role: UserRole.STUDENT, gender: Gender.FEMALE },
        [ComfortTag.PEER_MENTOR_ASSISTED],
        'HOST',
      ).eligible,
    ).toBe(false);

    expect(
      evaluateComfortEligibility(
        { role: UserRole.PEER_MENTOR, gender: Gender.FEMALE },
        [ComfortTag.PEER_MENTOR_ASSISTED],
        'HOST',
      ).eligible,
    ).toBe(true);

    const staffJoin = evaluateComfortEligibility(
      { role: UserRole.CAMPUS_STAFF, gender: Gender.FEMALE },
      [],
      'JOIN',
    );
    expect(staffJoin.eligible).toBe(false);
    expect(staffJoin.code).toBe(ErrorCode.FORBIDDEN);
  });
});

describe('Phase 2 Unit: Pod Status & 09:00-18:00 WIB Slot Calculator', () => {
  const start = new Date('2026-12-01T03:00:00.000Z');
  const end = new Date('2026-12-01T05:00:00.000Z');

  it('applies MAINTENANCE > CLOSED > OCCUPIED > GRACE_PERIOD > AVAILABLE precedence', () => {
    expect(
      computePodLiveStatus({
        isMaintenance: true,
        hasActiveBlock: false,
        isWithinOperatingHours: true,
        activeMeet: { status: MeetStatus.ACTIVE, startTime: start, endTime: end, checkedInCount: 2 },
        now: start,
      }),
    ).toBe(PodLiveStatus.MAINTENANCE);

    expect(
      computePodLiveStatus({
        isMaintenance: false,
        hasActiveBlock: false,
        isWithinOperatingHours: false,
        activeMeet: null,
        now: start,
      }),
    ).toBe(PodLiveStatus.CLOSED);

    expect(
      computePodLiveStatus({
        isMaintenance: false,
        hasActiveBlock: false,
        isWithinOperatingHours: true,
        activeMeet: { status: MeetStatus.SCHEDULED, startTime: start, endTime: end, checkedInCount: 0 },
        now: new Date(start.getTime() - 4 * 60 * 1000),
      }),
    ).toBe(PodLiveStatus.GRACE_PERIOD);

    expect(
      computePodLiveStatus({
        isMaintenance: false,
        hasActiveBlock: false,
        isWithinOperatingHours: true,
        activeMeet: { status: MeetStatus.CHECKIN_OPEN, startTime: start, endTime: end, checkedInCount: 1 },
        now: start,
      }),
    ).toBe(PodLiveStatus.OCCUPIED);
  });

  it('computes 18 thirty-minute WIB slots and marks booked/blocked intervals accurately', () => {
    expect(isTimeWithinOperatingHoursWib('08:59')).toBe(false);
    expect(isTimeWithinOperatingHoursWib('09:00')).toBe(true);
    expect(isTimeWithinOperatingHoursWib('17:59')).toBe(true);
    expect(isTimeWithinOperatingHoursWib('18:00')).toBe(false);

    const slots = computeDailyPodSlots({
      dateYmd: '2026-12-01',
      openTimeWib: '09:00',
      closeTimeWib: '18:00',
      isPodMaintenance: false,
      meets: [
        {
          meetId: 'm1',
          courseCode: 'IF2110',
          startTime: wibDateTimeToUtc('2026-12-01', '09:00'),
          endTime: wibDateTimeToUtc('2026-12-01', '10:30'),
        },
      ],
      blocks: [
        {
          reason: 'Facility Inspection',
          startTime: wibDateTimeToUtc('2026-12-01', '13:00'),
          endTime: wibDateTimeToUtc('2026-12-01', '14:00'),
        },
      ],
    });

    expect(slots).toHaveLength(18);
    expect(slots[0]?.state).toBe('BOOKED');
    expect(slots[2]?.state).toBe('BOOKED');
    expect(slots[3]?.state).toBe('AVAILABLE');
    expect(slots[8]?.state).toBe('BLOCKED');
    expect(findNextFreeSlotWib(slots, '09:15')).toBe('10:30 - 11:00 WIB');
  });
});

describe('Phase 2 Unit: Storage PDF Validation Helpers', () => {
  it('verifies %PDF- magic bytes, 10 MB limit, and filename sanitization', () => {
    expect(hasPdfMagicBytes(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true);
    expect(hasPdfMagicBytes(new TextEncoder().encode('PK\x03\x04'))).toBe(false);

    expect(isAllowedPdfSize(1024)).toBe(true);
    expect(isAllowedPdfSize(0)).toBe(false);
    expect(isAllowedPdfSize(MAX_PDF_BYTES + 1)).toBe(false);

    expect(sanitizePdfFilename('../../My Notes (UTS).pdf')).toBe('my-notes-uts-.pdf');
  });
});
