import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type CheckinRequestDto,
  type CheckinResponse,
  ErrorCode,
  type HostQrQueryDto,
  type HostQrResponse,
  type MeetStatus,
  type ToggleChecklistDto,
  type ToggleChecklistResponse,
  evaluateGeofence,
  generateRotatingQrToken,
  verifyRotatingQrToken,
} from '@restudy/shared';
import { and, eq, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import type { AuthenticatedUser } from '../auth/auth.types';
import { AppError } from '../common/errors/app-error';
import { loadEnv } from '../config/env';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import {
  buildings,
  meetChecklistItems,
  meetParticipants,
  pods,
  studyMeets,
} from '../db/schema';
import { MeetsService } from '../meets/meets.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const CHECKIN_OPEN_BEFORE_MS = 5 * 60_000;
const CHECKIN_CLOSE_AFTER_MS = 10 * 60_000;

@Injectable()
export class CheckinService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly meetsService: MeetsService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  async getHostFallbackQr(
    meetId: string,
    query: HostQrQueryDto,
    actor: AuthenticatedUser,
  ): Promise<HostQrResponse> {
    const [row] = await this.db
      .select({
        meetId: studyMeets.id,
        hostId: studyMeets.hostId,
        status: studyMeets.status,
        podId: pods.id,
        podCode: pods.code,
        qrSecret: pods.qrSecret,
        buildingLat: buildings.latitude,
        buildingLng: buildings.longitude,
        checkinRadiusMeters: buildings.checkinRadiusMeters,
      })
      .from(studyMeets)
      .innerJoin(pods, eq(studyMeets.podId, pods.id))
      .innerJoin(buildings, eq(pods.buildingId, buildings.id))
      .where(eq(studyMeets.id, meetId));

    if (!row) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }

    if (row.hostId !== actor.id) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Only the session host can display the fallback room QR.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (
      row.status !== 'SCHEDULED' &&
      row.status !== 'CHECKIN_OPEN' &&
      row.status !== 'ACTIVE'
    ) {
      throw new AppError(
        ErrorCode.CHECKIN_WINDOW_CLOSED,
        'Host fallback QR is unavailable after the session closes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const env = loadEnv();
    const bypassGeo = env.NODE_ENV !== 'production' && env.DEV_BYPASS_GEO;
    const geo = evaluateGeofence({
      userLat: query.lat,
      userLng: query.lng,
      accuracyMeters: query.accuracy,
      buildingLat: row.buildingLat,
      buildingLng: row.buildingLng,
      maxRadiusMeters: row.checkinRadiusMeters,
      bypassGeo,
    });

    if (!geo.allowed) {
      throw new AppError(
        ErrorCode.GEOFENCE_OUT_OF_RANGE,
        `Host must be within ${geo.effectiveRadiusMeters}m of Labtek V to unlock fallback room QR (measured ${geo.distanceMeters}m).`,
        HttpStatus.FORBIDDEN,
        {
          distanceMeters: geo.distanceMeters,
          effectiveRadiusMeters: geo.effectiveRadiusMeters,
        },
      );
    }

    const now = new Date();
    const rotating = await generateRotatingQrToken(row.podId, row.qrSecret, now.getTime());
    const qrDataUrl = await QRCode.toDataURL(rotating.token, {
      margin: 1,
      width: 320,
      errorCorrectionLevel: 'M',
    });

    return {
      meetId: row.meetId,
      podId: row.podId,
      podCode: row.podCode,
      geofence: {
        distanceMeters: geo.distanceMeters,
        effectiveRadiusMeters: geo.effectiveRadiusMeters,
        bypassed: geo.bypassed,
      },
      qr: {
        token: rotating.token,
        qrDataUrl,
        step: rotating.step,
        expiresAt: rotating.expiresAt.toISOString(),
        serverTimeUtc: now.toISOString(),
      },
    };
  }

  async checkIn(
    meetId: string,
    dto: CheckinRequestDto,
    actor: AuthenticatedUser,
  ): Promise<CheckinResponse> {
    const env = loadEnv();
    const bypassGeo = env.NODE_ENV !== 'production' && env.DEV_BYPASS_GEO;
    const now = new Date();

    const txResult = await this.db.transaction(async (tx) => {
      const lockRes = await tx.execute(
        sql`SELECT id, pod_id, status, start_time FROM study_meets WHERE id = ${meetId} FOR UPDATE`,
      );
      const lockedMeet = lockRes.rows[0] as
        | { id: string; pod_id: string; status: MeetStatus; start_time: Date | string }
        | undefined;

      if (!lockedMeet) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
      }

      if (
        lockedMeet.status === 'COMPLETED' ||
        lockedMeet.status === 'AUTO_RELEASED' ||
        lockedMeet.status === 'CANCELLED' ||
        lockedMeet.status === 'QUIZ_ACTIVE'
      ) {
        throw new AppError(
          ErrorCode.CHECKIN_WINDOW_CLOSED,
          `Check-in is closed because this meet is ${lockedMeet.status.toLowerCase()}.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const startMs = new Date(lockedMeet.start_time).getTime();
      const nowMs = now.getTime();
      if (nowMs < startMs - CHECKIN_OPEN_BEFORE_MS || nowMs > startMs + CHECKIN_CLOSE_AFTER_MS) {
        throw new AppError(
          ErrorCode.CHECKIN_WINDOW_CLOSED,
          'Check-in opens 5 minutes before start time and closes 10 minutes after start time.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const [participant] = await tx
        .select({
          id: meetParticipants.id,
          status: meetParticipants.status,
          checkedInAt: meetParticipants.checkedInAt,
          checkinDistanceM: meetParticipants.checkinDistanceM,
        })
        .from(meetParticipants)
        .where(and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.userId, actor.id)));

      if (!participant || participant.status !== 'CONFIRMED') {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Only confirmed participants can check in to this study meet.',
          HttpStatus.FORBIDDEN,
        );
      }

      const [podAndBuilding] = await tx
        .select({
          podId: pods.id,
          qrSecret: pods.qrSecret,
          buildingLat: buildings.latitude,
          buildingLng: buildings.longitude,
          checkinRadiusMeters: buildings.checkinRadiusMeters,
        })
        .from(pods)
        .innerJoin(buildings, eq(pods.buildingId, buildings.id))
        .where(eq(pods.id, lockedMeet.pod_id));

      if (!podAndBuilding) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Pod configuration missing.', HttpStatus.NOT_FOUND);
      }

      if (participant.checkedInAt) {
        const allConfirmed = await tx
          .select({ checkedInAt: meetParticipants.checkedInAt })
          .from(meetParticipants)
          .where(
            and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.status, 'CONFIRMED')),
          );
        const checkedInCount = allConfirmed.filter((p) => p.checkedInAt !== null).length;

        return {
          alreadyCheckedIn: true,
          checkedInAt: participant.checkedInAt,
          checkedInCount,
          distanceMeters: participant.checkinDistanceM ?? 0,
          effectiveRadiusMeters: podAndBuilding.checkinRadiusMeters,
          geofenceBypassed: bypassGeo,
          podId: lockedMeet.pod_id,
          transitionedToActive: false,
        };
      }

      const qrCheck = await verifyRotatingQrToken({
        token: dto.token,
        expectedPodId: lockedMeet.pod_id,
        secret: podAndBuilding.qrSecret,
        nowMs,
        stepTolerance: 1,
      });

      if (!qrCheck.valid) {
        if (qrCheck.reason === 'EXPIRED') {
          throw new AppError(
            ErrorCode.QR_EXPIRED,
            'QR token expired. Please scan the fresh code on the room kiosk display.',
            HttpStatus.BAD_REQUEST,
          );
        }
        throw new AppError(
          ErrorCode.QR_INVALID,
          `Invalid pod QR code (${qrCheck.reason.toLowerCase()}).`,
          HttpStatus.BAD_REQUEST,
        );
      }

      const geo = evaluateGeofence({
        userLat: dto.lat,
        userLng: dto.lng,
        accuracyMeters: dto.accuracy,
        buildingLat: podAndBuilding.buildingLat,
        buildingLng: podAndBuilding.buildingLng,
        maxRadiusMeters: podAndBuilding.checkinRadiusMeters,
        bypassGeo,
      });

      if (!geo.allowed) {
        throw new AppError(
          ErrorCode.GEOFENCE_OUT_OF_RANGE,
          `Move inside Labtek V (${geo.effectiveRadiusMeters}m allowed, currently ${geo.distanceMeters}m away) to complete check-in.`,
          HttpStatus.FORBIDDEN,
          {
            distanceMeters: geo.distanceMeters,
            effectiveRadiusMeters: geo.effectiveRadiusMeters,
          },
        );
      }

      await tx
        .update(meetParticipants)
        .set({
          checkedInAt: now,
          checkinLat: dto.lat,
          checkinLng: dto.lng,
          checkinDistanceM: geo.distanceMeters,
        })
        .where(eq(meetParticipants.id, participant.id));

      let transitionedToActive = false;
      if (lockedMeet.status === 'SCHEDULED' || lockedMeet.status === 'CHECKIN_OPEN') {
        await tx
          .update(studyMeets)
          .set({ status: 'ACTIVE', updatedAt: now })
          .where(eq(studyMeets.id, meetId));
        transitionedToActive = true;
      }

      const allConfirmed = await tx
        .select({ checkedInAt: meetParticipants.checkedInAt })
        .from(meetParticipants)
        .where(
          and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.status, 'CONFIRMED')),
        );
      const checkedInCount = allConfirmed.filter((p) => p.checkedInAt !== null).length;

      return {
        alreadyCheckedIn: false,
        checkedInAt: now,
        checkedInCount,
        distanceMeters: geo.distanceMeters,
        effectiveRadiusMeters: geo.effectiveRadiusMeters,
        geofenceBypassed: geo.bypassed,
        podId: lockedMeet.pod_id,
        transitionedToActive,
      };
    });

    if (!txResult.alreadyCheckedIn) {
      this.realtimeGateway.broadcastCheckinRecorded(meetId, actor.id, txResult.checkedInCount);
      if (txResult.transitionedToActive) {
        this.realtimeGateway.broadcastMeetStateChanged(meetId, 'ACTIVE');
      }
      await this.realtimeGateway.broadcastPodUpdated(txResult.podId);
    }

    const meet = await this.meetsService.getMeetById(meetId, actor);

    return {
      alreadyCheckedIn: txResult.alreadyCheckedIn,
      checkedInAt: txResult.checkedInAt.toISOString(),
      checkedInCount: txResult.checkedInCount,
      distanceMeters: txResult.distanceMeters,
      effectiveRadiusMeters: txResult.effectiveRadiusMeters,
      geofenceBypassed: txResult.geofenceBypassed,
      meet,
    };
  }

  async toggleChecklistItem(
    meetId: string,
    itemId: string,
    dto: ToggleChecklistDto,
    actor: AuthenticatedUser,
  ): Promise<ToggleChecklistResponse> {
    const [meet] = await this.db
      .select({ id: studyMeets.id, status: studyMeets.status })
      .from(studyMeets)
      .where(eq(studyMeets.id, meetId));

    if (!meet) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Study meet not found.', HttpStatus.NOT_FOUND);
    }

    if (
      meet.status !== 'CHECKIN_OPEN' &&
      meet.status !== 'ACTIVE' &&
      meet.status !== 'QUIZ_ACTIVE'
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'Shared syllabus checklist is only editable during active check-in or session time.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [participant] = await this.db
      .select({
        status: meetParticipants.status,
        checkedInAt: meetParticipants.checkedInAt,
      })
      .from(meetParticipants)
      .where(and(eq(meetParticipants.meetId, meetId), eq(meetParticipants.userId, actor.id)));

    if (!participant || participant.status !== 'CONFIRMED' || !participant.checkedInAt) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Complete physical QR check-in first to toggle the shared syllabus checklist.',
        HttpStatus.FORBIDDEN,
      );
    }

    const now = new Date();
    const [updated] = await this.db
      .update(meetChecklistItems)
      .set({
        isCompleted: dto.isCompleted,
        completedBy: dto.isCompleted ? actor.id : null,
        completedAt: dto.isCompleted ? now : null,
      })
      .where(and(eq(meetChecklistItems.id, itemId), eq(meetChecklistItems.meetId, meetId)))
      .returning();

    if (!updated) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Syllabus checklist item not found in this meet.',
        HttpStatus.NOT_FOUND,
      );
    }

    const payload: ToggleChecklistResponse = {
      meetId,
      itemId: updated.id,
      isCompleted: updated.isCompleted,
      completedBy: updated.completedBy,
      completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
    };

    this.realtimeGateway.broadcastChecklistToggled(payload);
    return payload;
  }
}
