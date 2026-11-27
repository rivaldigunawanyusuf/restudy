import { Body, Controller, Post } from '@nestjs/common';
import { TelemetryEventSchema } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import { TelemetryService } from './telemetry.service';

@Controller('telemetry')
export class TelemetryController {
  constructor(private readonly telemetryService: TelemetryService) {}

  @Post('events')
  recordEvent(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    const dto = TelemetryEventSchema.parse(body);
    return this.telemetryService.recordEvent(user.id, dto);
  }
}
