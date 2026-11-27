import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PushStatusResponse, PushSubscriptionDto } from '@restudy/shared';
import { and, count, eq, inArray, isNotNull } from 'drizzle-orm';
import webPush from 'web-push';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { meetParticipants, pushSubscriptions } from '../db/schema';

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly vapidPublicKey: string;
  private readonly vapidPrivateKey: string;
  private readonly vapidSubject: string;
  private vapidConfigured = false;

  constructor(@Inject(DB_CLIENT) private readonly db: Database) {
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
    const envSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:restudy@itb.ac.id';

    const looksPlaceholder =
      !envPub ||
      !envPriv ||
      envPub.startsWith('dev-vapid') ||
      envPriv.startsWith('dev-vapid') ||
      envPub.length < 40;

    if (looksPlaceholder) {
      const generated = webPush.generateVAPIDKeys();
      this.vapidPublicKey = generated.publicKey;
      this.vapidPrivateKey = generated.privateKey;
    } else {
      this.vapidPublicKey = envPub;
      this.vapidPrivateKey = envPriv;
    }
    this.vapidSubject = envSubject;

    try {
      webPush.setVapidDetails(this.vapidSubject, this.vapidPublicKey, this.vapidPrivateKey);
      this.vapidConfigured = true;
    } catch (error) {
      this.logger.warn(`Failed to configure VAPID details: ${String(error)}`);
      this.vapidConfigured = false;
    }
  }

  getPublicKey(): { publicKey: string } {
    return { publicKey: this.vapidPublicKey };
  }

  async getStatus(userId: string): Promise<PushStatusResponse> {
    const [row] = await this.db
      .select({ total: count() })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    const subscriptionCount = Number(row?.total ?? 0);
    return {
      enabled: subscriptionCount > 0,
      subscriptionCount,
      vapidPublicKey: this.vapidConfigured ? this.vapidPublicKey : null,
    };
  }

  async subscribe(userId: string, dto: PushSubscriptionDto): Promise<PushStatusResponse> {
    await this.db
      .insert(pushSubscriptions)
      .values({
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId,
          p256dh: dto.keys.p256dh,
          auth: dto.keys.auth,
        },
      });

    return this.getStatus(userId);
  }

  async unsubscribe(userId: string, endpoint?: string): Promise<PushStatusResponse> {
    if (endpoint) {
      await this.db
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
    } else {
      await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    }
    return this.getStatus(userId);
  }

  async notifyMeetConfirmedUsers(
    meetId: string,
    payload: PushNotificationPayload,
    checkedInOnly = false,
  ): Promise<number> {
    const conditions = [
      eq(meetParticipants.meetId, meetId),
      eq(meetParticipants.status, 'CONFIRMED'),
    ];
    if (checkedInOnly) {
      conditions.push(isNotNull(meetParticipants.checkedInAt));
    }

    const rows = await this.db
      .select({ userId: meetParticipants.userId })
      .from(meetParticipants)
      .where(and(...conditions));

    return this.notifyUsers(
      rows.map((row) => row.userId),
      payload,
    );
  }

  async notifyUsers(userIds: string[], payload: PushNotificationPayload): Promise<number> {
    if (!this.vapidConfigured || userIds.length === 0) {
      return 0;
    }

    const uniqueUserIds = [...new Set(userIds)];
    const subs = await this.db
      .select()
      .from(pushSubscriptions)
      .where(inArray(pushSubscriptions.userId, uniqueUserIds));

    if (subs.length === 0) {
      return 0;
    }

    const body = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url,
      tag: payload.tag ?? 'restudy-meet',
    });

    let sent = 0;
    const staleEndpoints: string[] = [];

    const results = await Promise.allSettled(
      subs.map((sub) =>
        webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          body,
        ),
      ),
    );

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        sent += 1;
        return;
      }
      const err = result.reason as { statusCode?: number; message?: string } | undefined;
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        const endpoint = subs[idx]?.endpoint;
        if (endpoint) {
          staleEndpoints.push(endpoint);
        }
      } else {
        this.logger.debug(`Web Push delivery skipped for ${subs[idx]?.endpoint}: ${err?.message ?? String(err)}`);
      }
    });

    if (staleEndpoints.length > 0) {
      await this.db
        .delete(pushSubscriptions)
        .where(inArray(pushSubscriptions.endpoint, staleEndpoints))
        .catch(() => undefined);
    }

    return sent;
  }
}
