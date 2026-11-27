import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACTIVE_MEET_STATUSES,
  type BuildingSummary,
  type ComfortTag,
  ErrorCode,
  type MeetStatus,
  type PodActiveMeetSummary,
  type PodLiveItem,
  type PodLiveResponse,
  type PodScheduleResponse,
  formatWibDate,
  formatWibTime,
  wibDateTimeToUtc,
} from '@restudy/shared';
import { and, asc, eq, gt, inArray, lt, lte } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  buildings,
  courses,
  meetParticipants,
  podBlocks,
  pods,
  studyMeets,
} from '../db/schema';
import {
  computeDailyPodSlots,
  computePodLiveStatus,
  findNextFreeSlotWib,
  isTimeWithinOperatingHoursWib,
} from './pods.calculator';

@Injectable()
export class PodsService {
  constructor(@Inject(DB_CLIENT) private readonly db: Database) {}

  private toBuildingSummary(row: typeof buildings.$inferSelect): BuildingSummary {
    return {
      id: row.id,
      name: row.name,
      latitude: row.latitude,
      longitude: row.longitude,
      checkinRadiusMeters: row.checkinRadiusMeters,
      openTimeWib: row.openTimeWib.slice(0, 5),
      closeTimeWib: row.closeTimeWib.slice(0, 5),
    };
  }

  async getLiveMap(now = new Date()): Promise<PodLiveResponse> {
    const [building] = await this.db.select().from(buildings).limit(1);
    if (!building) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Campus building configuration missing.', HttpStatus.NOT_FOUND);
    }

    const buildingSummary = this.toBuildingSummary(building);
    const currentWibDate = formatWibDate(now);
    const currentWibTime = formatWibTime(now);
    const isWithinOperatingHours = isTimeWithinOperatingHoursWib(
      currentWibTime,
      buildingSummary.openTimeWib,
      buildingSummary.closeTimeWib,
    );

    const podRows = await this.db
      .select()
      .from(pods)
      .where(eq(pods.buildingId, building.id))
      .orderBy(asc(pods.code));

    const dayStartUtc = wibDateTimeToUtc(currentWibDate, '00:00');
    const dayEndUtc = wibDateTimeToUtc(currentWibDate, '23:59');

    const activeDayMeets = await this.db
      .select({
        id: studyMeets.id,
        podId: studyMeets.podId,
        title: studyMeets.title,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
        seatLimit: studyMeets.seatLimit,
        comfortTags: studyMeets.comfortTags,
        status: studyMeets.status,
        courseCode: courses.code,
        courseName: courses.name,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .where(
        and(
          inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
          lt(studyMeets.startTime, dayEndUtc),
          gt(studyMeets.endTime, dayStartUtc),
        ),
      );

    const dayBlocks = await this.db
      .select()
      .from(podBlocks)
      .where(and(lt(podBlocks.startTime, dayEndUtc), gt(podBlocks.endTime, dayStartUtc)));

    const activeMeetIds = activeDayMeets.map((m) => m.id);
    const participantRows =
      activeMeetIds.length > 0
        ? await this.db
            .select({
              meetId: meetParticipants.meetId,
              status: meetParticipants.status,
              checkedInAt: meetParticipants.checkedInAt,
            })
            .from(meetParticipants)
            .where(inArray(meetParticipants.meetId, activeMeetIds))
        : [];

    const countsByMeet = new Map<string, { confirmed: number; checkedIn: number }>();
    for (const p of participantRows) {
      if (p.status !== 'CONFIRMED') {
        continue;
      }
      const entry = countsByMeet.get(p.meetId) ?? { confirmed: 0, checkedIn: 0 };
      entry.confirmed += 1;
      if (p.checkedInAt) {
        entry.checkedIn += 1;
      }
      countsByMeet.set(p.meetId, entry);
    }

    const graceLeadMs = 5 * 60 * 1000;

    const livePods = podRows.map((pod) => {
      const podMeets = activeDayMeets.filter((m) => m.podId === pod.id);
      const podDayBlocks = dayBlocks.filter((b) => b.podId === pod.id);

      const hasActiveBlock = podDayBlocks.some(
        (b) => b.startTime <= now && b.endTime > now,
      );

      const currentMeet =
        podMeets.find((m) => {
          const graceStart = new Date(m.startTime.getTime() - graceLeadMs);
          return graceStart <= now && m.endTime > now;
        }) ?? null;

      const currentCounts = currentMeet
        ? countsByMeet.get(currentMeet.id) ?? { confirmed: 0, checkedIn: 0 }
        : { confirmed: 0, checkedIn: 0 };

      const liveStatus = computePodLiveStatus({
        isMaintenance: pod.isMaintenance,
        hasActiveBlock,
        isWithinOperatingHours,
        activeMeet: currentMeet
          ? {
              status: currentMeet.status as MeetStatus,
              startTime: currentMeet.startTime,
              endTime: currentMeet.endTime,
              checkedInCount: currentCounts.checkedIn,
            }
          : null,
        now,
      });

      const activeMeetSummary: PodActiveMeetSummary | null = currentMeet
        ? {
            id: currentMeet.id,
            title: currentMeet.title,
            courseCode: currentMeet.courseCode,
            courseName: currentMeet.courseName,
            startTime: currentMeet.startTime.toISOString(),
            endTime: currentMeet.endTime.toISOString(),
            startTimeWib: formatWibTime(currentMeet.startTime),
            endTimeWib: formatWibTime(currentMeet.endTime),
            status: currentMeet.status as MeetStatus,
            confirmedCount: currentCounts.confirmed,
            seatLimit: currentMeet.seatLimit,
            checkedInCount: currentCounts.checkedIn,
            comfortTags: currentMeet.comfortTags as ComfortTag[],
          }
        : null;

      const todaySlots = computeDailyPodSlots({
        dateYmd: currentWibDate,
        openTimeWib: buildingSummary.openTimeWib,
        closeTimeWib: buildingSummary.closeTimeWib,
        isPodMaintenance: pod.isMaintenance,
        meets: podMeets.map((m) => ({
          meetId: m.id,
          courseCode: m.courseCode,
          startTime: m.startTime,
          endTime: m.endTime,
        })),
        blocks: podDayBlocks.map((b) => ({
          reason: b.reason,
          startTime: b.startTime,
          endTime: b.endTime,
        })),
      });

      const nextFreeSlotWib = isWithinOperatingHours
        ? findNextFreeSlotWib(todaySlots, currentWibTime)
        : findNextFreeSlotWib(todaySlots, '00:00');

      return {
        id: pod.id,
        code: pod.code,
        name: pod.name,
        capacity: pod.capacity,
        floorX: pod.floorX,
        floorY: pod.floorY,
        floorW: pod.floorW,
        floorH: pod.floorH,
        isMaintenance: pod.isMaintenance,
        liveStatus,
        activeMeetSummary,
        nextFreeSlotWib,
      };
    });

    return {
      building: buildingSummary,
      serverTimeUtc: now.toISOString(),
      currentWibDate,
      currentWibTime,
      isWithinOperatingHours,
      pods: livePods,
    };
  }

  async getSinglePodLive(
    podId: string,
    now = new Date(),
  ): Promise<{ pod: PodLiveItem; building: BuildingSummary }> {
    const liveMap = await this.getLiveMap(now);
    const pod = liveMap.pods.find((item) => item.id === podId);
    if (!pod) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Pod not found.', HttpStatus.NOT_FOUND);
    }
    return {
      pod,
      building: liveMap.building,
    };
  }

  async getPodSchedule(podId: string, dateYmd?: string): Promise<PodScheduleResponse> {
    const targetDate = dateYmd ?? formatWibDate(new Date());

    const [pod] = await this.db.select().from(pods).where(eq(pods.id, podId));
    if (!pod) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Pod not found.', HttpStatus.NOT_FOUND);
    }

    const [building] = await this.db
      .select()
      .from(buildings)
      .where(eq(buildings.id, pod.buildingId));
    if (!building) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Building not found.', HttpStatus.NOT_FOUND);
    }

    const buildingSummary = this.toBuildingSummary(building);
    const dayStartUtc = wibDateTimeToUtc(targetDate, '00:00');
    const dayEndUtc = wibDateTimeToUtc(targetDate, '23:59');

    const dayMeets = await this.db
      .select({
        id: studyMeets.id,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
        courseCode: courses.code,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .where(
        and(
          eq(studyMeets.podId, pod.id),
          inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
          lte(studyMeets.startTime, dayEndUtc),
          gt(studyMeets.endTime, dayStartUtc),
        ),
      );

    const dayBlocks = await this.db
      .select()
      .from(podBlocks)
      .where(
        and(
          eq(podBlocks.podId, pod.id),
          lte(podBlocks.startTime, dayEndUtc),
          gt(podBlocks.endTime, dayStartUtc),
        ),
      );

    const slots = computeDailyPodSlots({
      dateYmd: targetDate,
      openTimeWib: buildingSummary.openTimeWib,
      closeTimeWib: buildingSummary.closeTimeWib,
      isPodMaintenance: pod.isMaintenance,
      meets: dayMeets.map((m) => ({
        meetId: m.id,
        courseCode: m.courseCode,
        startTime: m.startTime,
        endTime: m.endTime,
      })),
      blocks: dayBlocks.map((b) => ({
        reason: b.reason,
        startTime: b.startTime,
        endTime: b.endTime,
      })),
    });

    return {
      pod: {
        id: pod.id,
        code: pod.code,
        name: pod.name,
        capacity: pod.capacity,
        isMaintenance: pod.isMaintenance,
      },
      building: buildingSummary,
      date: targetDate,
      slots,
    };
  }
}
