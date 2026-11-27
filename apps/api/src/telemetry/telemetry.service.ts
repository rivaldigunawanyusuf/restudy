import { Inject, Injectable } from '@nestjs/common';
import type { TelemetryEventDto } from '@restudy/shared';
import type { Database } from '../db/client';
import { DB_CLIENT } from '../db/database.module';
import { telemetryEvents } from '../db/schema';

@Injectable()
export class TelemetryService {
  constructor(@Inject(DB_CLIENT) private readonly db: Database) {}

  async recordEvent(userId: string, dto: TelemetryEventDto) {
    const [inserted] = await this.db
      .insert(telemetryEvents)
      .values({
        userId,
        meetId: dto.meetId ?? null,
        eventType: dto.eventType,
        durationMs: dto.durationMs ?? null,
        metadata: dto.metadata ?? {},
      })
      .returning();

    return {
      id: inserted!.id,
      eventType: inserted!.eventType,
      durationMs: inserted!.durationMs,
      createdAt: inserted!.createdAt.toISOString(),
    };
  }
}
