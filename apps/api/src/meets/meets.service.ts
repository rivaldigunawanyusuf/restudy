import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ACTIVE_MEET_STATUSES,
  type AttachMeetMaterialDto,
  type ComfortTag,
  type CreateMeetDto,
  ErrorCode,
  type JoinMeetDto,
  type JoinMeetResponse,
  type LeaveMeetResponse,
  type MeetCardSummary,
  type MeetDetailSummary,
  type MeetFilterQueryDto,
  type MeetMaterialSummary,
  type MeetStatus,
  type ParticipantStatus,
  type PresignPdfUploadDto,
  type PublicRosterMember,
  type StudyVibePreset,
  UserRole,
  formatWibDate,
  formatWibTime,
  validateOperatingHoursWib,
  wibDateTimeToUtc,
} from '@restudy/shared';
import { and, asc, count, eq, gt, inArray, lt, ne, sql } from 'drizzle-orm';
import type { AuthenticatedUser } from '../auth/auth.types';
import { evaluateComfortEligibility } from '../auth/comfort-policy';
import { AppError } from '../common/errors/app-error';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  buildings,
  courses,
  meetChecklistItems,
  meetMaterials,
  meetMcqs,
  meetParticipants,
  podBlocks,
  pods,
  studyMeets,
  syllabusTopics,
  users,
} from '../db/schema';
import { LifecycleService } from '../lifecycle/lifecycle.service';
import { PushService } from '../push/push.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { StorageService } from '../storage/storage.service';

const MAX_MATERIALS_PER_MEET = 3;
const FREE_CANCEL_MINUTES = 30;
const HOST_LATE_CANCEL_PENALTY = 5;

function toPublicDisplayName(fullName: string): string {
  return fullName.replace(/\s*\(.*?\)\s*/g, ' ').trim() || fullName;
}

function computeInitials(fullName: string): string {
  const parts = toPublicDisplayName(fullName).split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'RS';
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function extractPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') {
    return null;
  }
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') {
    return direct;
  }
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === 'string') {
      return nested;
    }
  }
  return null;
}

type DbExecutor = Pick<Database, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

interface LockedMeetRow {
  id: string;
  pod_id: string;
  course_id: string;
  host_id: string;
  seat_limit: number;
  comfort_tags: string[];
  status: MeetStatus;
  start_time: Date | string;
  end_time: Date | string;
}

@Injectable()
export class MeetsService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly storageService: StorageService,
    private readonly lifecycleService: LifecycleService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly pushService: PushService,
  ) {}

  private async hasUserOverlappingConfirmedMeet(
    tx: DbExecutor,
    userId: string,
    startTime: Date,
    endTime: Date,
    excludeMeetId?: string,
  ): Promise<boolean> {
    const conditions = [
      eq(meetParticipants.userId, userId),
      eq(meetParticipants.status, 'CONFIRMED'),
      inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES]),
      lt(studyMeets.startTime, endTime),
      gt(studyMeets.endTime, startTime),
    ];

    if (excludeMeetId) {
      conditions.push(ne(studyMeets.id, excludeMeetId));
    }

    const [conflict] = await tx
      .select({ meetId: studyMeets.id })
      .from(meetParticipants)
      .innerJoin(studyMeets, eq(meetParticipants.meetId, studyMeets.id))
      .where(and(...conditions))
      .limit(1);

    return Boolean(conflict);
  }

  async listMeets(
    query: MeetFilterQueryDto,
    viewer: AuthenticatedUser | null,
  ): Promise<MeetCardSummary[]> {
    const conditions = [inArray(studyMeets.status, [...ACTIVE_MEET_STATUSES])];

    if (query.courseId) {
      conditions.push(eq(studyMeets.courseId, query.courseId));
    } else if (query.courseIds) {
      const ids = query.courseIds
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      if (ids.length > 0) {
        conditions.push(inArray(studyMeets.courseId, ids));
      }
    }

    if (query.date) {
      const startUtc = wibDateTimeToUtc(query.date, '00:00');
      const endUtc = wibDateTimeToUtc(query.date, '23:59');
      conditions.push(lt(studyMeets.startTime, endUtc));
      conditions.push(gt(studyMeets.endTime, startUtc));
    }

    if (query.clubFeatured) {
      conditions.push(eq(studyMeets.isClubFeatured, true));
    }

    if (query.joined === 'me') {
      if (!viewer) {
        throw new AppError(
          ErrorCode.UNAUTHORIZED,
          'Sign in to view your joined study meets.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      const userMeets = await this.db
        .select({ meetId: meetParticipants.meetId })
        .from(meetParticipants)
        .where(
          and(
            eq(meetParticipants.userId, viewer.id),
            inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
          ),
        );
      const joinedIds = userMeets.map((row) => row.meetId);
      if (joinedIds.length === 0) {
        return [];
      }
      conditions.push(inArray(studyMeets.id, joinedIds));
    }

    const rows = await this.db
      .select({
        id: studyMeets.id,
        title: studyMeets.title,
        goalNote: studyMeets.goalNote,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
        seatLimit: studyMeets.seatLimit,
        comfortTags: studyMeets.comfortTags,
        vibePreset: studyMeets.vibePreset,
        isClubFeatured: studyMeets.isClubFeatured,
        status: studyMeets.status,
        courseId: courses.id,
        courseCode: courses.code,
        courseName: courses.name,
        clubName: courses.clubName,
        podId: pods.id,
        podCode: pods.code,
        podName: pods.name,
        podCapacity: pods.capacity,
        hostId: users.id,
        hostName: users.fullName,
        hostRole: users.role,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .innerJoin(pods, eq(studyMeets.podId, pods.id))
      .innerJoin(users, eq(studyMeets.hostId, users.id))
      .where(and(...conditions))
      .orderBy(asc(studyMeets.startTime));

    if (rows.length === 0) {
      return [];
    }

    const meetIds = rows.map((row) => row.id);
    const hostByMeetId = new Map(rows.map((row) => [row.id, row.hostId]));

    const [participantRows, topicRows] = await Promise.all([
      this.db
        .select({
          meetId: meetParticipants.meetId,
          userId: meetParticipants.userId,
          status: meetParticipants.status,
          waitlistPosition: meetParticipants.waitlistPosition,
          checkedInAt: meetParticipants.checkedInAt,
          fullName: users.fullName,
          role: users.role,
        })
        .from(meetParticipants)
        .innerJoin(users, eq(meetParticipants.userId, users.id))
        .where(inArray(meetParticipants.meetId, meetIds))
        .orderBy(asc(meetParticipants.joinedAt)),
      this.db
        .select({
          meetId: meetChecklistItems.meetId,
          title: syllabusTopics.title,
        })
        .from(meetChecklistItems)
        .innerJoin(syllabusTopics, eq(meetChecklistItems.syllabusTopicId, syllabusTopics.id))
        .where(inArray(meetChecklistItems.meetId, meetIds))
        .orderBy(asc(syllabusTopics.sortOrder)),
    ]);

    const seatMap = new Map<
      string,
      {
        confirmed: number;
        waitlisted: number;
        viewerStatus: ParticipantStatus | null;
        rosterPreview: PublicRosterMember[];
      }
    >();

    for (const p of participantRows) {
      const entry = seatMap.get(p.meetId) ?? {
        confirmed: 0,
        waitlisted: 0,
        viewerStatus: null,
        rosterPreview: [],
      };
      if (p.status === 'CONFIRMED') {
        entry.confirmed += 1;
        if (entry.rosterPreview.length < 6) {
          const displayName = toPublicDisplayName(p.fullName);
          entry.rosterPreview.push({
            userId: p.userId,
            displayName,
            initials: computeInitials(displayName),
            role: p.role as UserRole,
            isHost: hostByMeetId.get(p.meetId) === p.userId,
            checkedIn: Boolean(p.checkedInAt),
            waitlistPosition: null,
          });
        }
      } else if (p.status === 'WAITLISTED') {
        entry.waitlisted += 1;
      }

      if (viewer && p.userId === viewer.id && (p.status === 'CONFIRMED' || p.status === 'WAITLISTED')) {
        entry.viewerStatus = p.status as ParticipantStatus;
      }
      seatMap.set(p.meetId, entry);
    }

    const topicsByMeet = new Map<string, string[]>();
    for (const topic of topicRows) {
      const list = topicsByMeet.get(topic.meetId) ?? [];
      list.push(topic.title);
      topicsByMeet.set(topic.meetId, list);
    }

    const mapped: MeetCardSummary[] = rows.map((row) => {
      const seats = seatMap.get(row.id) ?? {
        confirmed: 0,
        waitlisted: 0,
        viewerStatus: null,
        rosterPreview: [],
      };
      const comfortTags = row.comfortTags as ComfortTag[];
      const policy = evaluateComfortEligibility(
        viewer ? { role: viewer.role, gender: viewer.gender } : null,
        comfortTags,
        'JOIN',
      );
      const isHost = Boolean(viewer && viewer.id === row.hostId);
      const hostRole = row.hostRole as UserRole;

      return {
        id: row.id,
        title: row.title,
        goalNote: row.goalNote,
        startTime: row.startTime.toISOString(),
        endTime: row.endTime.toISOString(),
        wibDate: formatWibDate(row.startTime),
        startTimeWib: formatWibTime(row.startTime),
        endTimeWib: formatWibTime(row.endTime),
        seatLimit: row.seatLimit,
        confirmedCount: seats.confirmed,
        waitlistCount: seats.waitlisted,
        comfortTags,
        vibePreset: row.vibePreset as StudyVibePreset,
        isClubFeatured: row.isClubFeatured,
        status: row.status as MeetStatus,
        course: {
          id: row.courseId,
          code: row.courseCode,
          name: row.courseName,
          clubName: row.clubName || `${row.courseCode} Study Club`,
        },
        pod: {
          id: row.podId,
          code: row.podCode,
          name: row.podName,
          capacity: row.podCapacity,
        },
        host: {
          id: row.hostId,
          fullName: toPublicDisplayName(row.hostName),
          initials: computeInitials(row.hostName),
          isPeerMentor: hostRole === UserRole.PEER_MENTOR,
          isClubLeader: hostRole === UserRole.CLUB_LEADER,
        },
        topicTitles: topicsByMeet.get(row.id) ?? [],
        rosterPreview: seats.rosterPreview,
        eligibility: {
          canJoin: policy.eligible && !isHost && seats.viewerStatus === null,
          reason: policy.reason,
          viewerStatus: seats.viewerStatus,
          isHost,
        },
      };
    });

    return mapped.filter((item) => {
      if (query.tag && !item.comfortTags.includes(query.tag)) {
        return false;
      }
      if (query.openOnly && item.confirmedCount >= item.seatLimit) {
        return false;
      }
      return true;
    });
  }

  async getMeetById(meetId: string, viewer: AuthenticatedUser | null): Promise<MeetDetailSummary> {
    const [row] = await this.db
      .select({
        id: studyMeets.id,
        title: studyMeets.title,
        goalNote: studyMeets.goalNote,
        startTime: studyMeets.startTime,
        endTime: studyMeets.endTime,
        seatLimit: studyMeets.seatLimit,
        comfortTags: studyMeets.comfortTags,
        vibePreset: studyMeets.vibePreset,
        isClubFeatured: studyMeets.isClubFeatured,
        status: studyMeets.status,
        courseId: courses.id,
        courseCode: courses.code,
        courseName: courses.name,
        clubName: courses.clubName,
        podId: pods.id,
        podCode: pods.code,
        podName: pods.name,
        podCapacity: pods.capacity,
        hostId: users.id,
        hostName: users.fullName,
        hostRole: users.role,
      })
      .from(studyMeets)
      .innerJoin(courses, eq(studyMeets.courseId, courses.id))
      .innerJoin(pods, eq(studyMeets.podId, pods.id))
      .innerJoin(users, eq(studyMeets.hostId, users.id))
      .where(eq(studyMeets.id, meetId));

    if (!row) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }

    const [participantRows, checklistRows, materialRows, mcqRows] = await Promise.all([
      this.db
        .select({
          userId: meetParticipants.userId,
          status: meetParticipants.status,
          waitlistPosition: meetParticipants.waitlistPosition,
          checkedInAt: meetParticipants.checkedInAt,
          joinedAt: meetParticipants.joinedAt,
          fullName: users.fullName,
          role: users.role,
        })
        .from(meetParticipants)
        .innerJoin(users, eq(meetParticipants.userId, users.id))
        .where(eq(meetParticipants.meetId, row.id))
        .orderBy(asc(meetParticipants.waitlistPosition), asc(meetParticipants.joinedAt)),
      this.db
        .select({
          id: meetChecklistItems.id,
          syllabusTopicId: meetChecklistItems.syllabusTopicId,
          weekNumber: syllabusTopics.weekNumber,
          title: syllabusTopics.title,
          isCompleted: meetChecklistItems.isCompleted,
          completedBy: meetChecklistItems.completedBy,
          completedAt: meetChecklistItems.completedAt,
        })
        .from(meetChecklistItems)
        .innerJoin(syllabusTopics, eq(meetChecklistItems.syllabusTopicId, syllabusTopics.id))
        .where(eq(meetChecklistItems.meetId, row.id))
        .orderBy(asc(syllabusTopics.sortOrder)),
      this.db
        .select({
          id: meetMaterials.id,
          title: meetMaterials.title,
          mimeType: meetMaterials.mimeType,
          sizeBytes: meetMaterials.sizeBytes,
          fileKey: meetMaterials.fileKey,
          externalUrl: meetMaterials.externalUrl,
        })
        .from(meetMaterials)
        .where(eq(meetMaterials.meetId, row.id))
        .orderBy(asc(meetMaterials.createdAt)),
      this.db
        .select({ value: count() })
        .from(meetMcqs)
        .where(eq(meetMcqs.meetId, row.id)),
    ]);

    const confirmedRoster: PublicRosterMember[] = [];
    const waitlistRoster: PublicRosterMember[] = [];
    let viewerStatus: ParticipantStatus | null = null;

    for (const p of participantRows) {
      const displayName = toPublicDisplayName(p.fullName);
      const member: PublicRosterMember = {
        userId: p.userId,
        displayName,
        initials: computeInitials(displayName),
        role: p.role as UserRole,
        isHost: p.userId === row.hostId,
        checkedIn: Boolean(p.checkedInAt),
        waitlistPosition: p.status === 'WAITLISTED' ? p.waitlistPosition : null,
      };

      if (p.status === 'CONFIRMED') {
        confirmedRoster.push(member);
      } else if (p.status === 'WAITLISTED') {
        waitlistRoster.push(member);
      }

      if (viewer && p.userId === viewer.id && (p.status === 'CONFIRMED' || p.status === 'WAITLISTED')) {
        viewerStatus = p.status as ParticipantStatus;
      }
    }

    const comfortTags = row.comfortTags as ComfortTag[];
    const policy = evaluateComfortEligibility(
      viewer ? { role: viewer.role, gender: viewer.gender } : null,
      comfortTags,
      'JOIN',
    );
    const isHost = Boolean(viewer && viewer.id === row.hostId);
    const isJoinableStatus = row.status === 'SCHEDULED' || row.status === 'CHECKIN_OPEN';
    const hostRole = row.hostRole as UserRole;

    return {
      id: row.id,
      title: row.title,
      goalNote: row.goalNote,
      startTime: row.startTime.toISOString(),
      endTime: row.endTime.toISOString(),
      wibDate: formatWibDate(row.startTime),
      startTimeWib: formatWibTime(row.startTime),
      endTimeWib: formatWibTime(row.endTime),
      seatLimit: row.seatLimit,
      confirmedCount: confirmedRoster.length,
      waitlistCount: waitlistRoster.length,
      comfortTags,
      vibePreset: row.vibePreset as StudyVibePreset,
      isClubFeatured: row.isClubFeatured,
      status: row.status as MeetStatus,
      course: {
        id: row.courseId,
        code: row.courseCode,
        name: row.courseName,
        clubName: row.clubName || `${row.courseCode} Study Club`,
      },
      pod: {
        id: row.podId,
        code: row.podCode,
        name: row.podName,
        capacity: row.podCapacity,
      },
      host: {
        id: row.hostId,
        fullName: toPublicDisplayName(row.hostName),
        initials: computeInitials(row.hostName),
        isPeerMentor: hostRole === UserRole.PEER_MENTOR,
        isClubLeader: hostRole === UserRole.CLUB_LEADER,
      },
      topicTitles: checklistRows.map((c) => c.title),
      rosterPreview: confirmedRoster.slice(0, 6),
      eligibility: {
        canJoin: isJoinableStatus && policy.eligible && !isHost && viewerStatus === null,
        reason: isJoinableStatus ? policy.reason : `This study meet is ${row.status.toLowerCase()}.`,
        viewerStatus,
        isHost,
      },
      checklist: checklistRows.map((c) => ({
        id: c.id,
        syllabusTopicId: c.syllabusTopicId,
        weekNumber: c.weekNumber,
        title: c.title,
        isCompleted: c.isCompleted,
        completedBy: c.completedBy,
        completedAt: c.completedAt ? c.completedAt.toISOString() : null,
      })),
      materials: materialRows.map((m) => ({
        id: m.id,
        title: m.title,
        mimeType: m.mimeType,
        sizeBytes: m.sizeBytes,
        hasFile: Boolean(m.fileKey),
        externalUrl: m.externalUrl,
      })),
      mcqCount: mcqRows[0]?.value ?? 0,
      confirmedRoster,
      waitlistRoster,
      canUploadMaterial: Boolean(viewer && (isHost || viewerStatus === 'CONFIRMED')),
    };
  }

  async createMeet(dto: CreateMeetDto, actor: AuthenticatedUser): Promise<MeetDetailSummary> {
    if (actor.role === UserRole.CAMPUS_STAFF) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Campus staff accounts manage facilities and cannot host student study meets.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [freshUser] = await this.db
      .select({
        id: users.id,
        role: users.role,
        gender: users.gender,
        bookingCooldownUntil: users.bookingCooldownUntil,
      })
      .from(users)
      .where(eq(users.id, actor.id));

    if (!freshUser) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'User account not found.', HttpStatus.UNAUTHORIZED);
    }

    const now = new Date();
    if (freshUser.bookingCooldownUntil && freshUser.bookingCooldownUntil > now) {
      throw new AppError(
        ErrorCode.COOLDOWN_ACTIVE,
        `Your hosting cooldown ends at ${freshUser.bookingCooldownUntil.toISOString()}.`,
        HttpStatus.FORBIDDEN,
        { bookingCooldownUntil: freshUser.bookingCooldownUntil.toISOString() },
      );
    }

    const comfortPolicy = evaluateComfortEligibility(
      { role: freshUser.role as UserRole, gender: actor.gender },
      dto.comfortTags,
      'HOST',
    );
    if (!comfortPolicy.eligible) {
      throw new AppError(
        comfortPolicy.code ?? ErrorCode.COMFORT_FILTER_DENIED,
        comfortPolicy.reason ?? 'Not eligible to host with selected comfort filters.',
        HttpStatus.FORBIDDEN,
      );
    }

    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);
    const durationMinutes = Math.round((endTime.getTime() - startTime.getTime()) / 60_000);
    if (durationMinutes < 30 || durationMinutes > 180) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'Study meet duration must be between 30 and 180 minutes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [podRow] = await this.db
      .select({
        id: pods.id,
        capacity: pods.capacity,
        isMaintenance: pods.isMaintenance,
        openTimeWib: buildings.openTimeWib,
        closeTimeWib: buildings.closeTimeWib,
      })
      .from(pods)
      .innerJoin(buildings, eq(pods.buildingId, buildings.id))
      .where(eq(pods.id, dto.podId));

    if (!podRow) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Discussion pod not found.', HttpStatus.NOT_FOUND);
    }
    if (podRow.isMaintenance) {
      throw new AppError(
        ErrorCode.POD_CONFLICT,
        'Selected pod is currently locked for maintenance.',
        HttpStatus.CONFLICT,
      );
    }
    if (dto.seatLimit > podRow.capacity) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Seat limit (${dto.seatLimit}) exceeds pod capacity (${podRow.capacity}).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const hoursCheck = validateOperatingHoursWib(
      startTime,
      endTime,
      podRow.openTimeWib.slice(0, 5),
      podRow.closeTimeWib.slice(0, 5),
    );
    if (!hoursCheck.valid) {
      throw new AppError(
        ErrorCode.OUTSIDE_OPERATING_HOURS,
        hoursCheck.reason ?? 'Requested time is outside campus operating hours.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [courseRow] = await this.db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.id, dto.courseId), eq(courses.isActive, true)));
    if (!courseRow) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Selected course was not found.', HttpStatus.NOT_FOUND);
    }

    const uniqueTopicIds = Array.from(new Set(dto.syllabusTopicIds));
    const validTopics = await this.db
      .select({ id: syllabusTopics.id })
      .from(syllabusTopics)
      .where(
        and(eq(syllabusTopics.courseId, dto.courseId), inArray(syllabusTopics.id, uniqueTopicIds)),
      );
    if (validTopics.length !== uniqueTopicIds.length) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'All selected syllabus topics must belong to the chosen course.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.initialMcq.syllabusTopicId) {
      const [mcqTopic] = await this.db
        .select({ id: syllabusTopics.id })
        .from(syllabusTopics)
        .where(
          and(
            eq(syllabusTopics.id, dto.initialMcq.syllabusTopicId),
            eq(syllabusTopics.courseId, dto.courseId),
          ),
        );
      if (!mcqTopic) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'Initial MCQ topic must belong to the chosen course.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const allowFeatured =
      actor.role === UserRole.CLUB_LEADER || actor.role === UserRole.PEER_MENTOR;
    const isClubFeatured = allowFeatured ? Boolean(dto.isClubFeatured) : false;

    const createdMeetId = await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM users WHERE id = ${actor.id} FOR UPDATE`);

      const [blockConflict] = await tx
        .select({ id: podBlocks.id, reason: podBlocks.reason })
        .from(podBlocks)
        .where(
          and(
            eq(podBlocks.podId, dto.podId),
            lt(podBlocks.startTime, endTime),
            gt(podBlocks.endTime, startTime),
          ),
        )
        .limit(1);

      if (blockConflict) {
        throw new AppError(
          ErrorCode.POD_CONFLICT,
          `Pod is blocked by staff (${blockConflict.reason}) during that window.`,
          HttpStatus.CONFLICT,
        );
      }

      const hasUserOverlap = await this.hasUserOverlappingConfirmedMeet(
        tx,
        actor.id,
        startTime,
        endTime,
      );
      if (hasUserOverlap) {
        throw new AppError(
          ErrorCode.OVERLAPPING_USER_MEET,
          'You already have a confirmed study meet overlapping that time slot.',
          HttpStatus.CONFLICT,
        );
      }

      let insertedMeet: { id: string } | undefined;
      try {
        [insertedMeet] = await tx
          .insert(studyMeets)
          .values({
            podId: dto.podId,
            courseId: dto.courseId,
            hostId: actor.id,
            title: dto.title,
            goalNote: dto.goalNote ?? null,
            startTime,
            endTime,
            seatLimit: dto.seatLimit,
            comfortTags: dto.comfortTags,
            vibePreset: dto.vibePreset,
            isClubFeatured,
            status: 'SCHEDULED',
          })
          .returning({ id: studyMeets.id });
      } catch (err: unknown) {
        if (extractPgErrorCode(err) === '23P01') {
          throw new AppError(
            ErrorCode.POD_CONFLICT,
            'Selected discussion pod is already booked for an overlapping time slot.',
            HttpStatus.CONFLICT,
          );
        }
        throw err;
      }

      const meetId = insertedMeet!.id;

      await tx.insert(meetChecklistItems).values(
        uniqueTopicIds.map((topicId) => ({
          meetId,
          syllabusTopicId: topicId,
          isCompleted: false,
        })),
      );

      await tx.insert(meetParticipants).values({
        meetId,
        userId: actor.id,
        status: 'CONFIRMED',
        waitlistPosition: null,
      });

      await tx.insert(meetMcqs).values({
        meetId,
        authorId: actor.id,
        syllabusTopicId: dto.initialMcq.syllabusTopicId ?? uniqueTopicIds[0] ?? null,
        questionText: dto.initialMcq.questionText,
        optionA: dto.initialMcq.optionA,
        optionB: dto.initialMcq.optionB,
        optionC: dto.initialMcq.optionC,
        optionD: dto.initialMcq.optionD,
        correctOption: dto.initialMcq.correctOption,
        explanation: dto.initialMcq.explanation ?? null,
      });

      return meetId;
    });

    await this.lifecycleService.scheduleMeetLifecycle(createdMeetId, startTime, endTime);
    await this.realtimeGateway.broadcastPodUpdated(dto.podId);

    return this.getMeetById(createdMeetId, actor);
  }

  async joinMeet(
    meetId: string,
    dto: JoinMeetDto,
    actor: AuthenticatedUser,
  ): Promise<JoinMeetResponse> {
    if (actor.role === UserRole.CAMPUS_STAFF) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Campus staff accounts have read-only lobby access.',
        HttpStatus.FORBIDDEN,
      );
    }

    const result = await this.db.transaction(async (tx) => {
      const lockRes = await tx.execute(
        sql`SELECT id, pod_id, course_id, host_id, seat_limit, comfort_tags, status, start_time, end_time FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const lockedMeet = lockRes.rows[0] as LockedMeetRow | undefined;

      if (!lockedMeet) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
      }

      if (lockedMeet.status !== 'SCHEDULED' && lockedMeet.status !== 'CHECKIN_OPEN') {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `This study meet is ${lockedMeet.status.toLowerCase()} and no longer accepts new seats.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      if (lockedMeet.host_id === actor.id) {
        throw new AppError(
          ErrorCode.ALREADY_JOINED,
          'You already hold Host Seat #1 in this study meet.',
          HttpStatus.CONFLICT,
        );
      }

      const comfortPolicy = evaluateComfortEligibility(
        { role: actor.role, gender: actor.gender },
        lockedMeet.comfort_tags ?? [],
        'JOIN',
      );
      if (!comfortPolicy.eligible) {
        throw new AppError(
          comfortPolicy.code ?? ErrorCode.COMFORT_FILTER_DENIED,
          comfortPolicy.reason ?? 'You do not meet the comfort filter requirements for this meet.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (dto.mcq.syllabusTopicId) {
        const [topicRow] = await tx
          .select({ id: syllabusTopics.id })
          .from(syllabusTopics)
          .where(
            and(
              eq(syllabusTopics.id, dto.mcq.syllabusTopicId),
              eq(syllabusTopics.courseId, lockedMeet.course_id),
            ),
          );
        if (!topicRow) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'Selected MCQ syllabus topic does not belong to this meet course.',
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      const [existingParticipant] = await tx
        .select({
          id: meetParticipants.id,
          status: meetParticipants.status,
        })
        .from(meetParticipants)
        .where(and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.userId, actor.id)));

      if (
        existingParticipant &&
        (existingParticipant.status === 'CONFIRMED' || existingParticipant.status === 'WAITLISTED')
      ) {
        throw new AppError(
          ErrorCode.ALREADY_JOINED,
          'You already hold a seat or waitlist spot in this study meet.',
          HttpStatus.CONFLICT,
        );
      }

      const meetStart = new Date(lockedMeet.start_time);
      const meetEnd = new Date(lockedMeet.end_time);
      const hasOverlap = await this.hasUserOverlappingConfirmedMeet(
        tx,
        actor.id,
        meetStart,
        meetEnd,
        meetId,
      );
      if (hasOverlap) {
        throw new AppError(
          ErrorCode.OVERLAPPING_USER_MEET,
          'You already have another confirmed study meet overlapping this schedule.',
          HttpStatus.CONFLICT,
        );
      }

      const activeRows = await tx
        .select({
          status: meetParticipants.status,
          waitlistPosition: meetParticipants.waitlistPosition,
        })
        .from(meetParticipants)
        .where(
          and(
            eq(meetParticipants.meetId, meetId),
            inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
          ),
        );

      const confirmedCount = activeRows.filter((row) => row.status === 'CONFIRMED').length;
      const maxWaitPos = activeRows.reduce((max, row) => {
        if (row.status === 'WAITLISTED' && (row.waitlistPosition ?? 0) > max) {
          return row.waitlistPosition ?? 0;
        }
        return max;
      }, 0);

      const assignedStatus: ParticipantStatus =
        confirmedCount < lockedMeet.seat_limit ? 'CONFIRMED' : 'WAITLISTED';
      const waitlistPosition = assignedStatus === 'WAITLISTED' ? maxWaitPos + 1 : null;

      await tx
        .insert(meetMcqs)
        .values({
          meetId,
          authorId: actor.id,
          syllabusTopicId: dto.mcq.syllabusTopicId ?? null,
          questionText: dto.mcq.questionText,
          optionA: dto.mcq.optionA,
          optionB: dto.mcq.optionB,
          optionC: dto.mcq.optionC,
          optionD: dto.mcq.optionD,
          correctOption: dto.mcq.correctOption,
          explanation: dto.mcq.explanation ?? null,
        })
        .onConflictDoUpdate({
          target: [meetMcqs.meetId, meetMcqs.authorId],
          set: {
            syllabusTopicId: dto.mcq.syllabusTopicId ?? null,
            questionText: dto.mcq.questionText,
            optionA: dto.mcq.optionA,
            optionB: dto.mcq.optionB,
            optionC: dto.mcq.optionC,
            optionD: dto.mcq.optionD,
            correctOption: dto.mcq.correctOption,
            explanation: dto.mcq.explanation ?? null,
          },
        });

      await tx
        .insert(meetParticipants)
        .values({
          meetId,
          userId: actor.id,
          status: assignedStatus,
          waitlistPosition,
        })
        .onConflictDoUpdate({
          target: [meetParticipants.meetId, meetParticipants.userId],
          set: {
            status: assignedStatus,
            waitlistPosition,
            joinedAt: new Date(),
          },
        });

      return {
        participantStatus: assignedStatus,
        waitlistPosition,
      };
    });

    const meet = await this.getMeetById(meetId, actor);
    this.realtimeGateway.broadcastMeetSeatUpdated(
      meetId,
      meet.confirmedCount,
      meet.waitlistCount,
      meet.seatLimit,
    );
    await this.realtimeGateway.broadcastPodUpdated(meet.pod.id);

    return {
      ...result,
      meet,
    };
  }

  async leaveOrCancelMeet(meetId: string, actor: AuthenticatedUser): Promise<LeaveMeetResponse> {
    const txOutcome = await this.db.transaction(async (tx) => {
      const lockRes = await tx.execute(
        sql`SELECT id, pod_id, course_id, host_id, seat_limit, comfort_tags, status, start_time, end_time FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const lockedMeet = lockRes.rows[0] as LockedMeetRow | undefined;

      if (!lockedMeet) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
      }

      if (lockedMeet.status !== 'SCHEDULED' && lockedMeet.status !== 'CHECKIN_OPEN') {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'Cannot leave or cancel a study meet after check-in closes.',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (lockedMeet.host_id === actor.id) {
        const meetStart = new Date(lockedMeet.start_time);
        const minutesUntilStart = (meetStart.getTime() - Date.now()) / 60_000;
        let penalty = 0;

        if (minutesUntilStart < FREE_CANCEL_MINUTES) {
          const [hostRow] = await tx
            .select({ reliabilityScore: users.reliabilityScore })
            .from(users)
            .where(eq(users.id, actor.id));
          if (hostRow) {
            const nextScore = Math.max(0, hostRow.reliabilityScore - HOST_LATE_CANCEL_PENALTY);
            penalty = hostRow.reliabilityScore - nextScore;
            await tx
              .update(users)
              .set({ reliabilityScore: nextScore, updatedAt: new Date() })
              .where(eq(users.id, actor.id));
          }
        }

        await tx
          .update(studyMeets)
          .set({ status: 'CANCELLED', updatedAt: new Date() })
          .where(eq(studyMeets.id, meetId));

        await tx
          .update(meetParticipants)
          .set({ status: 'CANCELLED', waitlistPosition: null })
          .where(
            and(
              eq(meetParticipants.meetId, meetId),
              inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
            ),
          );

        return {
          podId: lockedMeet.pod_id,
          seatLimit: lockedMeet.seat_limit,
          response: {
            action: 'MEET_CANCELLED' as const,
            reliabilityPenaltyApplied: penalty,
            promotedUserId: null,
          },
        };
      }

      const [memberRow] = await tx
        .select({
          id: meetParticipants.id,
          status: meetParticipants.status,
        })
        .from(meetParticipants)
        .where(
          and(
            eq(meetParticipants.meetId, meetId),
            eq(meetParticipants.userId, actor.id),
            inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
          ),
        );

      if (!memberRow) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          'You do not hold an active seat or waitlist entry in this study meet.',
          HttpStatus.NOT_FOUND,
        );
      }

      const wasConfirmed = memberRow.status === 'CONFIRMED';

      await tx
        .update(meetParticipants)
        .set({ status: 'CANCELLED', waitlistPosition: null })
        .where(eq(meetParticipants.id, memberRow.id));

      let promotedUserId: string | null = null;
      const meetStart = new Date(lockedMeet.start_time);
      const meetEnd = new Date(lockedMeet.end_time);

      const waitlistedQueue = await tx
        .select({
          id: meetParticipants.id,
          userId: meetParticipants.userId,
          waitlistPosition: meetParticipants.waitlistPosition,
        })
        .from(meetParticipants)
        .where(
          and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.status, 'WAITLISTED')),
        )
        .orderBy(asc(meetParticipants.waitlistPosition), asc(meetParticipants.joinedAt));

      const remainingWaitlisted: Array<{ id: string }> = [];

      for (const candidate of waitlistedQueue) {
        if (wasConfirmed && !promotedUserId) {
          const hasOverlap = await this.hasUserOverlappingConfirmedMeet(
            tx,
            candidate.userId,
            meetStart,
            meetEnd,
            meetId,
          );
          if (!hasOverlap) {
            await tx
              .update(meetParticipants)
              .set({ status: 'CONFIRMED', waitlistPosition: null })
              .where(eq(meetParticipants.id, candidate.id));
            promotedUserId = candidate.userId;
            continue;
          }
        }
        remainingWaitlisted.push({ id: candidate.id });
      }

      for (let idx = 0; idx < remainingWaitlisted.length; idx += 1) {
        await tx
          .update(meetParticipants)
          .set({ waitlistPosition: idx + 1 })
          .where(eq(meetParticipants.id, remainingWaitlisted[idx]!.id));
      }

      return {
        podId: lockedMeet.pod_id,
        seatLimit: lockedMeet.seat_limit,
        response: {
          action: 'LEFT_MEET' as const,
          reliabilityPenaltyApplied: 0,
          promotedUserId,
        },
      };
    });

    if (txOutcome.response.action === 'MEET_CANCELLED') {
      await this.lifecycleService.cancelMeetLifecycle(meetId);
      this.realtimeGateway.broadcastMeetStateChanged(meetId, 'CANCELLED');
    } else {
      const updatedRows = await this.db
        .select({ status: meetParticipants.status })
        .from(meetParticipants)
        .where(
          and(
            eq(meetParticipants.meetId, meetId),
            inArray(meetParticipants.status, ['CONFIRMED', 'WAITLISTED']),
          ),
        );
      const confirmedCount = updatedRows.filter((r) => r.status === 'CONFIRMED').length;
      const waitlistCount = updatedRows.filter((r) => r.status === 'WAITLISTED').length;
      this.realtimeGateway.broadcastMeetSeatUpdated(
        meetId,
        confirmedCount,
        waitlistCount,
        txOutcome.seatLimit,
      );

      if (txOutcome.response.promotedUserId) {
        await this.pushService.notifyUsers([txOutcome.response.promotedUserId], {
          title: 'Seat confirmed from waitlist',
          body: 'A seat opened up in your waitlisted study meet. You are now confirmed.',
          url: `/meets/${meetId}`,
          tag: `promoted-${meetId}`,
        });
      }
    }

    await this.realtimeGateway.broadcastPodUpdated(txOutcome.podId);
    return txOutcome.response;
  }

  private async assertCanUploadMaterial(meetId: string, userId: string): Promise<void> {
    const [meet] = await this.db
      .select({ id: studyMeets.id, hostId: studyMeets.hostId, status: studyMeets.status })
      .from(studyMeets)
      .where(eq(studyMeets.id, meetId));

    if (!meet) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }

    const [participant] = await this.db
      .select({ status: meetParticipants.status })
      .from(meetParticipants)
      .where(and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.userId, userId)));

    const isAuthorized = meet.hostId === userId || participant?.status === 'CONFIRMED';
    if (!isAuthorized) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Only the host or confirmed participants can attach materials to this meet.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [materialCountRow] = await this.db
      .select({ value: count() })
      .from(meetMaterials)
      .where(eq(meetMaterials.meetId, meetId));

    if ((materialCountRow?.value ?? 0) >= MAX_MATERIALS_PER_MEET) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Each study meet accepts at most ${MAX_MATERIALS_PER_MEET} pinned materials.`,
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  async presignMaterialUpload(
    meetId: string,
    dto: PresignPdfUploadDto,
    actor: AuthenticatedUser,
  ) {
    await this.assertCanUploadMaterial(meetId, actor.id);
    return this.storageService.createPresignedPdfUpload(actor.id, dto);
  }

  async attachMaterial(
    meetId: string,
    dto: AttachMeetMaterialDto,
    actor: AuthenticatedUser,
  ): Promise<MeetMaterialSummary> {
    await this.assertCanUploadMaterial(meetId, actor.id);

    if (dto.type === 'PDF') {
      const expectedPrefix = `materials/${actor.id}/`;
      if (!dto.fileKey.startsWith(expectedPrefix)) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Material file key does not belong to the uploading user.',
          HttpStatus.FORBIDDEN,
        );
      }

      const verified = await this.storageService.verifyUploadedPdfObject(dto.fileKey);
      const [inserted] = await this.db
        .insert(meetMaterials)
        .values({
          meetId,
          uploadedBy: actor.id,
          title: dto.title,
          fileKey: dto.fileKey,
          externalUrl: null,
          mimeType: 'application/pdf',
          sizeBytes: verified.sizeBytes,
        })
        .returning();

      return {
        id: inserted!.id,
        title: inserted!.title,
        mimeType: inserted!.mimeType,
        sizeBytes: inserted!.sizeBytes,
        hasFile: true,
        externalUrl: null,
      };
    }

    const [inserted] = await this.db
      .insert(meetMaterials)
      .values({
        meetId,
        uploadedBy: actor.id,
        title: dto.title,
        fileKey: null,
        externalUrl: dto.externalUrl,
        mimeType: 'text/uri-list',
        sizeBytes: 0,
      })
      .returning();

    return {
      id: inserted!.id,
      title: inserted!.title,
      mimeType: inserted!.mimeType,
      sizeBytes: inserted!.sizeBytes,
      hasFile: false,
      externalUrl: inserted!.externalUrl,
    };
  }

  async getMaterialDownloadUrl(
    meetId: string,
    materialId: string,
  ): Promise<{ downloadUrl: string; expiresInSeconds: number | null }> {
    const [material] = await this.db
      .select()
      .from(meetMaterials)
      .where(and(eq(meetMaterials.id, materialId), eq(meetMaterials.meetId, meetId)));

    if (!material) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study material not found.', HttpStatus.NOT_FOUND);
    }

    if (material.fileKey) {
      return this.storageService.createPresignedDownloadUrl(material.fileKey);
    }

    if (material.externalUrl) {
      return { downloadUrl: material.externalUrl, expiresInSeconds: null };
    }

    throw new AppError(ErrorCode.NOT_FOUND, 'Study material URL is unavailable.', HttpStatus.NOT_FOUND);
  }
}
