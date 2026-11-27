import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type KioskDemoLinkItem,
  type KioskPodStateResponse,
  generateRotatingQrToken,
} from '@restudy/shared';
import { asc, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { AppError } from '../common/errors/app-error';
import { loadEnv } from '../config/env';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { pods } from '../db/schema';
import { PodsService } from '../pods/pods.service';

@Injectable()
export class KioskService {
  constructor(
    @Inject(DB_CLIENT) private readonly db: Database,
    private readonly podsService: PodsService,
  ) {}

  async getDemoLinks(): Promise<KioskDemoLinkItem[]> {
    const env = loadEnv();
    if (env.NODE_ENV === 'production') {
      return [];
    }

    const podRows = await this.db
      .select({
        id: pods.id,
        code: pods.code,
        name: pods.name,
        kioskToken: pods.kioskToken,
      })
      .from(pods)
      .orderBy(asc(pods.code));

    return podRows.map((pod) => ({
      podId: pod.id,
      code: pod.code,
      name: pod.name,
      kioskToken: pod.kioskToken,
      kioskUrlPath: `/kiosk/pod/${pod.id}?token=${encodeURIComponent(pod.kioskToken)}`,
    }));
  }

  async getPodKioskState(podId: string, token: string): Promise<KioskPodStateResponse> {
    const [podRow] = await this.db.select().from(pods).where(eq(pods.id, podId));
    if (!podRow) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Discussion pod not found.', HttpStatus.NOT_FOUND);
    }

    if (podRow.kioskToken !== token) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Invalid room kiosk token.', HttpStatus.UNAUTHORIZED);
    }

    const now = new Date();
    const [{ pod, building }, rotatingQr] = await Promise.all([
      this.podsService.getSinglePodLive(podId, now),
      generateRotatingQrToken(podRow.id, podRow.qrSecret, now.getTime()),
    ]);

    const qrDataUrl = await QRCode.toDataURL(rotatingQr.token, {
      margin: 1,
      width: 320,
      errorCorrectionLevel: 'M',
    });

    return {
      pod,
      building,
      qr: {
        token: rotatingQr.token,
        qrDataUrl,
        step: rotatingQr.step,
        expiresAt: rotatingQr.expiresAt.toISOString(),
        serverTimeUtc: now.toISOString(),
      },
    };
  }
}
