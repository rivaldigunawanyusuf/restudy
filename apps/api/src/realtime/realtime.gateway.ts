import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type ChecklistToggledPayload,
  type KioskQrRotatedPayload,
  type MeetCheckinRecordedPayload,
  type MeetSeatUpdatedPayload,
  type MeetStateChangedPayload,
  type MeetStatus,
  type PodStatusUpdatedPayload,
  SOCKET_EVENTS,
  SOCKET_NAMESPACE,
  generateRotatingQrToken,
  getQrTimeStep,
  kioskRoom,
  mapLiveRoom,
  meetRoom,
} from '@restudy/shared';
import { eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import type { Namespace, Socket } from 'socket.io';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { pods } from '../db/schema';
import { PodsService } from '../pods/pods.service';

@Injectable()
@WebSocketGateway({
  namespace: SOCKET_NAMESPACE,
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private rotationInterval: NodeJS.Timeout | null = null;
  private lastQrStep = getQrTimeStep(Date.now());

  @WebSocketServer()
  server?: Namespace;

  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly podsService: PodsService,
  ) {}

  onModuleInit(): void {
    this.rotationInterval = setInterval(() => {
      void this.checkAndBroadcastQrRotation();
    }, 2000);
    this.rotationInterval.unref();
  }

  onModuleDestroy(): void {
    if (this.rotationInterval) {
      clearInterval(this.rotationInterval);
      this.rotationInterval = null;
    }
  }

  @SubscribeMessage('subscribe:map')
  async handleSubscribeMap(@ConnectedSocket() client: Socket) {
    await client.join(mapLiveRoom());
    return { ok: true, room: mapLiveRoom() };
  }

  @SubscribeMessage('unsubscribe:map')
  async handleUnsubscribeMap(@ConnectedSocket() client: Socket) {
    await client.leave(mapLiveRoom());
    return { ok: true };
  }

  @SubscribeMessage('subscribe:meet')
  async handleSubscribeMeet(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { meetId?: string },
  ) {
    if (!body?.meetId || typeof body.meetId !== 'string') {
      return { ok: false, error: 'INVALID_MEET_ID' };
    }
    const room = meetRoom(body.meetId);
    await client.join(room);
    return { ok: true, room };
  }

  @SubscribeMessage('unsubscribe:meet')
  async handleUnsubscribeMeet(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { meetId?: string },
  ) {
    if (body?.meetId && typeof body.meetId === 'string') {
      await client.leave(meetRoom(body.meetId));
    }
    return { ok: true };
  }

  @SubscribeMessage('subscribe:kiosk')
  async handleSubscribeKiosk(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { podId?: string; token?: string },
  ) {
    if (!body?.podId || !body?.token) {
      return { ok: false, error: 'MISSING_CREDENTIALS' };
    }
    const [pod] = await this.db
      .select({ id: pods.id, kioskToken: pods.kioskToken })
      .from(pods)
      .where(eq(pods.id, body.podId));
    if (!pod || pod.kioskToken !== body.token) {
      return { ok: false, error: 'UNAUTHORIZED' };
    }
    const room = kioskRoom(pod.id);
    await client.join(room);
    return { ok: true, room };
  }

  async broadcastPodUpdated(podId: string): Promise<void> {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    try {
      const { pod } = await this.podsService.getSinglePodLive(podId);
      const payload: PodStatusUpdatedPayload = {
        podId: pod.id,
        status: pod.liveStatus,
        activeMeetSummary: pod.activeMeetSummary,
        nextFreeSlotWib: pod.nextFreeSlotWib,
      };
      this.server.to(mapLiveRoom()).emit(SOCKET_EVENTS.POD_STATUS_UPDATED, payload);
    } catch (err: unknown) {
      this.logger.warn(
        `Failed to broadcast pod status update for ${podId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  broadcastMeetStateChanged(meetId: string, status: MeetStatus): void {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    const payload: MeetStateChangedPayload = {
      meetId,
      status,
      timestamp: new Date().toISOString(),
    };
    this.server.to(meetRoom(meetId)).emit(SOCKET_EVENTS.MEET_STATE_CHANGED, payload);
  }

  broadcastMeetSeatUpdated(
    meetId: string,
    confirmedCount: number,
    waitlistCount: number,
    seatLimit: number,
  ): void {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    const payload: MeetSeatUpdatedPayload = {
      meetId,
      confirmedCount,
      waitlistCount,
      seatLimit,
    };
    this.server.to(meetRoom(meetId)).emit(SOCKET_EVENTS.MEET_SEAT_UPDATED, payload);
  }

  broadcastCheckinRecorded(meetId: string, userId: string, checkedInCount: number): void {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    const payload: MeetCheckinRecordedPayload = {
      meetId,
      userId,
      checkedInCount,
    };
    this.server.to(meetRoom(meetId)).emit(SOCKET_EVENTS.MEET_CHECKIN_RECORDED, payload);
  }

  broadcastChecklistToggled(payload: ChecklistToggledPayload): void {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    this.server.to(meetRoom(payload.meetId)).emit(SOCKET_EVENTS.CHECKLIST_TOGGLED, payload);
  }

  broadcastKioskQrRotated(payload: KioskQrRotatedPayload): void {
    if (!this.server || typeof this.server.to !== 'function') {
      return;
    }
    this.server.to(kioskRoom(payload.podId)).emit(SOCKET_EVENTS.KIOSK_QR_ROTATED, payload);
  }

  private async checkAndBroadcastQrRotation(): Promise<void> {
    if (!this.server || !this.server.adapter?.rooms) {
      return;
    }
    const currentStep = getQrTimeStep(Date.now());
    if (currentStep === this.lastQrStep) {
      return;
    }
    this.lastQrStep = currentStep;

    const allPods = await this.db
      .select({ id: pods.id, qrSecret: pods.qrSecret })
      .from(pods);

    for (const pod of allPods) {
      const room = kioskRoom(pod.id);
      const subscribers = this.server.adapter.rooms.get(room)?.size ?? 0;
      if (subscribers === 0) {
        continue;
      }
      const qr = await generateRotatingQrToken(pod.id, pod.qrSecret);
      const qrDataUrl = await QRCode.toDataURL(qr.token, {
        margin: 1,
        width: 320,
        errorCorrectionLevel: 'M',
      });
      this.broadcastKioskQrRotated({
        podId: pod.id,
        token: qr.token,
        qrDataUrl,
        expiresAt: qr.expiresAt.toISOString(),
      });
    }
  }
}
