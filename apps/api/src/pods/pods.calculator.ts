import {
  type MeetStatus,
  PodLiveStatus,
  type PodSlotItem,
  wibDateTimeToUtc,
} from '@restudy/shared';

export interface ActiveMeetSnapshot {
  status: MeetStatus;
  startTime: Date;
  endTime: Date;
  checkedInCount: number;
}

export interface ComputePodStatusInput {
  isMaintenance: boolean;
  hasActiveBlock: boolean;
  isWithinOperatingHours: boolean;
  activeMeet: ActiveMeetSnapshot | null;
  now: Date;
}

const CHECKIN_OPEN_BEFORE_MS = 5 * 60 * 1000;
const AUTO_RELEASE_AFTER_MS = 10 * 60 * 1000;

export function computePodLiveStatus(input: ComputePodStatusInput): PodLiveStatus {
  if (input.isMaintenance || input.hasActiveBlock) {
    return PodLiveStatus.MAINTENANCE;
  }

  if (!input.isWithinOperatingHours) {
    return PodLiveStatus.CLOSED;
  }

  const meet = input.activeMeet;
  if (!meet) {
    return PodLiveStatus.AVAILABLE;
  }

  if (meet.status === 'ACTIVE' || meet.status === 'QUIZ_ACTIVE' || meet.checkedInCount > 0) {
    return PodLiveStatus.OCCUPIED;
  }

  const nowMs = input.now.getTime();
  const startMs = meet.startTime.getTime();
  if (
    meet.status === 'CHECKIN_OPEN' ||
    (meet.status === 'SCHEDULED' &&
      nowMs >= startMs - CHECKIN_OPEN_BEFORE_MS &&
      nowMs < startMs + AUTO_RELEASE_AFTER_MS)
  ) {
    return PodLiveStatus.GRACE_PERIOD;
  }

  return PodLiveStatus.AVAILABLE;
}

function parseHmMinutes(timeStr: string): number {
  const parts = timeStr.split(':');
  return Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);
}

function minutesToHm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isTimeWithinOperatingHoursWib(
  currentWibHm: string,
  openTimeWib = '09:00',
  closeTimeWib = '18:00',
): boolean {
  const cur = parseHmMinutes(currentWibHm);
  const open = parseHmMinutes(openTimeWib);
  const close = parseHmMinutes(closeTimeWib);
  return cur >= open && cur < close;
}

export interface DailySlotMeetWindow {
  meetId: string;
  courseCode: string;
  startTime: Date;
  endTime: Date;
}

export interface DailySlotBlockWindow {
  reason: string;
  startTime: Date;
  endTime: Date;
}

export function computeDailyPodSlots(params: {
  dateYmd: string;
  openTimeWib: string;
  closeTimeWib: string;
  isPodMaintenance: boolean;
  meets: DailySlotMeetWindow[];
  blocks: DailySlotBlockWindow[];
}): PodSlotItem[] {
  const openMinutes = parseHmMinutes(params.openTimeWib);
  const closeMinutes = parseHmMinutes(params.closeTimeWib);
  const slots: PodSlotItem[] = [];

  for (let m = openMinutes; m + 30 <= closeMinutes; m += 30) {
    const startWib = minutesToHm(m);
    const endWib = minutesToHm(m + 30);
    const startUtc = wibDateTimeToUtc(params.dateYmd, startWib);
    const endUtc = wibDateTimeToUtc(params.dateYmd, endWib);

    if (params.isPodMaintenance) {
      slots.push({
        startWib,
        endWib,
        startUtc: startUtc.toISOString(),
        endUtc: endUtc.toISOString(),
        state: 'MAINTENANCE',
        label: 'Maintenance',
        meetId: null,
        courseCode: null,
      });
      continue;
    }

    const overlappingBlock = params.blocks.find(
      (b) => startUtc < b.endTime && endUtc > b.startTime,
    );
    if (overlappingBlock) {
      slots.push({
        startWib,
        endWib,
        startUtc: startUtc.toISOString(),
        endUtc: endUtc.toISOString(),
        state: 'BLOCKED',
        label: overlappingBlock.reason,
        meetId: null,
        courseCode: null,
      });
      continue;
    }

    const overlappingMeet = params.meets.find(
      (meet) => startUtc < meet.endTime && endUtc > meet.startTime,
    );
    if (overlappingMeet) {
      slots.push({
        startWib,
        endWib,
        startUtc: startUtc.toISOString(),
        endUtc: endUtc.toISOString(),
        state: 'BOOKED',
        label: overlappingMeet.courseCode,
        meetId: overlappingMeet.meetId,
        courseCode: overlappingMeet.courseCode,
      });
      continue;
    }

    slots.push({
      startWib,
      endWib,
      startUtc: startUtc.toISOString(),
      endUtc: endUtc.toISOString(),
      state: 'AVAILABLE',
      label: 'Available',
      meetId: null,
      courseCode: null,
    });
  }

  return slots;
}

export function findNextFreeSlotWib(slots: PodSlotItem[], afterHm: string): string | null {
  const afterMinutes = parseHmMinutes(afterHm);
  const next = slots.find(
    (slot) => slot.state === 'AVAILABLE' && parseHmMinutes(slot.endWib) > afterMinutes,
  );
  return next ? `${next.startWib} - ${next.endWib} WIB` : null;
}
